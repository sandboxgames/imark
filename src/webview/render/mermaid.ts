// Lazy-loaded Mermaid renderer with a result cache. Colours and fonts come from the
// active theme (see diagramTheme.ts).
import { diagramConfig, diagramThemeVariables, inkOn, parseHex, toHex, type DiagramColors, type RGB } from './diagramTheme';
import { diagramType, naturalSize, withChartWidth, type Size } from './diagramSize';
import { effectiveBackground } from './themeHealth';
import { h } from '../ui/dom';

type Mermaid = typeof import('mermaid').default;

export type MermaidResult = { svg: string; size: Size | null; error?: undefined } | { svg?: undefined; error: string };

let loader: Promise<Mermaid> | null = null;
let colors: DiagramColors | null = null;
let themeKey = '';
let counter = 0;
const cache = new Map<string, Promise<MermaidResult>>();
const MAX_CACHE = 200;

/** Diagrams wait for the theme, so they are not drawn twice while a note opens. */
let themeKnown: () => void;
const ready = new Promise<void>((resolve) => (themeKnown = resolve));

// ---- theme ------------------------------------------------------------------------

let canvas: CanvasRenderingContext2D | null = null;

/** Any CSS colour as opaque RGB, blended over `behind`. */
function toRgb(value: string, behind: RGB): RGB {
  canvas ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  if (!canvas) return behind;
  canvas.globalCompositeOperation = 'copy';
  canvas.fillStyle = 'rgba(0, 0, 0, 0)';
  canvas.fillStyle = value;
  canvas.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
  const k = a / 255;
  return [r * k + behind[0] * (1 - k), g * k + behind[1] * (1 - k), b * k + behind[2] * (1 - k)];
}

/** Read the colours a diagram has to fit in with from the styles in effect at `host`. */
function readColors(host: HTMLElement): DiagramColors {
  const dark = document.body.classList.contains('theme-dark');
  const probe = document.createElement('span');
  // Themes may give diagrams a background of their own: measure a (hidden) one.
  const frame = h('div', 'markdown-rendered', h('div', 'imark-diagram', h('div', 'mermaid', probe)));
  frame.style.display = 'none';
  host.appendChild(frame);
  const color = (name: string, fallback: string, behind: RGB) => {
    probe.style.color = `var(${name}, ${fallback})`;
    return toRgb(getComputedStyle(probe).color, behind);
  };
  const [r, g, b] = effectiveBackground(probe, dark);
  const background: RGB = [r, g, b];
  const text = color('--text-normal', dark ? '#dadada' : '#222222', background);
  const muted = color('--text-muted', dark ? '#b3b3b3' : '#5c5c5c', background);
  const accent = color('--interactive-accent', '#7852ee', background);
  probe.style.fontFamily = 'var(--font-text)';
  const font = getComputedStyle(probe).fontFamily || 'sans-serif';
  frame.remove();
  return { dark, background, text, muted, accent, font };
}

function configure(m: Mermaid): void {
  if (!colors) return;
  m.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    logLevel: 5,
    suppressErrorRendering: true,
    themeVariables: diagramThemeVariables(colors),
    ...diagramConfig(colors),
  });
}

/**
 * Take over the colours and fonts of the active theme. Resolves to true when they
 * differ from those that diagrams have already been drawn with.
 */
export async function updateDiagramTheme(host: HTMLElement): Promise<boolean> {
  const next = readColors(host);
  const key = JSON.stringify(next);
  if (key === themeKey) return false;
  const first = !themeKey;
  colors = next;
  themeKey = key;
  cache.clear();
  if (loader) configure(await loader);
  themeKnown();
  return !first;
}

export function mermaidThemeKey(): string {
  return themeKey;
}

// ---- rendering ----------------------------------------------------------------------

function getMermaid(): Promise<Mermaid> {
  loader ??= import('mermaid').then((mod) => {
    configure(mod.default);
    return mod.default;
  });
  return loader;
}

/** Width available to a diagram in the visible view. */
function columnWidth(): number {
  for (const el of document.querySelectorAll<HTMLElement>('.cm-contentContainer, .markdown-reading-view > .markdown-preview-view > .markdown-preview-sizer')) {
    if (el.clientWidth) return Math.min(960, Math.max(480, el.clientWidth));
  }
  return 700;
}

/** Final touches Mermaid has no option for. */
function polish(markup: string, type: string): { svg: string; size: Size | null } {
  const template = document.createElement('template');
  template.innerHTML = markup;
  const svg = template.content.querySelector('svg');
  if (!svg) return { svg: markup, size: null };
  const role = svg.getAttribute('aria-roledescription');
  const size = naturalSize(svg.getAttribute('viewBox'), role ?? type);
  if (size) {
    svg.removeAttribute('width');
    svg.removeAttribute('height');
    svg.style.maxWidth = '';
  }
  if (role === 'pie') {
    // Percentages are written on the slices: choose dark or light text for each of them.
    const slices = svg.querySelectorAll<SVGPathElement>('path.pieCircle');
    svg.querySelectorAll<SVGTextElement>('text.slice').forEach((label, i) => {
      const fill = slices[i]?.getAttribute('fill') ?? '';
      if (/^#[0-9a-f]{6}$/i.test(fill)) label.style.fill = toHex(inkOn(parseHex(fill)));
    });
  }
  if (role === 'gantt') polishGantt(svg);
  return { svg: svg.outerHTML, size };
}

/** Recessive grid lines, and only as many dates on the axis as fit. */
function polishGantt(svg: SVGSVGElement): void {
  svg.querySelectorAll('.grid').forEach((axis) => {
    const ticks = [...axis.querySelectorAll('.tick')];
    const x = ticks.map((tick) => parseFloat(/translate\(([-\d.]+)/.exec(tick.getAttribute('transform') ?? '')?.[1] ?? '0'));
    // The colour of the theme is set on the tick; the line would take the text colour.
    for (const tick of ticks) tick.querySelector('line')?.removeAttribute('stroke');
    let free = -Infinity;
    ticks.forEach((tick, i) => {
      const text = tick.querySelector('text');
      if (!text) return;
      const width = textWidth(text.textContent ?? '', 10);
      if (x[i] - width / 2 < free) text.remove();
      else free = x[i] + width / 2 + 8;
    });
  });
}

/** Rough width of a text, enough to keep labels apart. */
function textWidth(text: string, size: number): number {
  let em = 0;
  for (const ch of text) em += ch > '\u2e7f' ? 1 : 0.6;
  return em * size;
}

export function renderMermaid(code: string): Promise<MermaidResult> {
  const type = diagramType(code);
  const width = type === 'gantt' ? columnWidth() : 0;
  const key = `${width} ${code}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const result = (async (): Promise<MermaidResult> => {
    try {
      await ready;
      const m = await getMermaid();
      const { svg } = await m.render(`imark-mermaid-${++counter}`, width ? withChartWidth(code, width) : code);
      return polish(svg, type);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return { error: msg.replace(/^Error:\s*/, '') };
    }
  })();
  if (cache.size >= MAX_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, result);
  return result;
}

let copies = 0;

/**
 * Markup for one more place in the page. Mermaid refers to arrow heads, gradients
 * and styles by id; with a shared id they would vanish as soon as the first copy
 * is hidden (for instance in the other view).
 */
export function uniqueSvg(svg: string): string {
  const id = /<svg[^>]*\sid="([^"]+)"/.exec(svg)?.[1];
  return id ? svg.split(id).join(`imark-diagram-${++copies}`) : svg;
}

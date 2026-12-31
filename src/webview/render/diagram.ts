// A diagram in a note, shown at a moderate size with a small toolbar (zoom, full
// screen, edit source). Used by the reading view and by the live preview.
import { t } from '../i18n';
import { h, iconButton } from '../ui/dom';
import { openMenu } from '../ui/menu';
import { openDiagramPreview } from '../ui/previewModal';
import { nextZoom, type Size } from './diagramSize';
import { renderMermaid, uniqueSvg } from './mermaid';

export interface DiagramOptions {
  /** Go to the source (editor only). */
  onEdit?(): void;
  /** The height may have changed. */
  onResize?(): void;
}

export interface Diagram {
  el: HTMLElement;
  /** Show another version of the source; the current drawing stays until the new one is ready. */
  update(code: string, delay?: number): void;
}

/** Zoom factors chosen by the user, by diagram source. */
const zooms = new Map<string, number>();
/** Last known sizes, to reserve the space while a diagram is drawn again. */
const sizes = new Map<string, Size>();

/** Expected height of a diagram that is not in the page yet. */
export function expectedHeight(code: string): number {
  return sizes.get(code)?.height ?? 200;
}

export function createDiagram(source: string, opts: DiagramOptions = {}): Diagram {
  let code = source;
  let markup = '';
  let request = 0;
  let timer: number | undefined;

  const canvas = h('div', 'mermaid is-loading');
  const zoomLabel = h('button', 'imark-diagram-zoom');
  zoomLabel.type = 'button';
  zoomLabel.title = t('diagram.reset');
  const tools = h('div', 'imark-diagram-tools');
  const message = h('div', 'mermaid-error-message');
  const el = h('div', 'imark-diagram', canvas, tools);

  const zoom = () => zooms.get(code) ?? 1;
  const setZoom = (value: number) => {
    if (Math.abs(value - 1) < 0.01) zooms.delete(code);
    else zooms.set(code, value);
    showZoom();
    opts.onResize?.();
  };
  const showZoom = () => {
    const z = zoom();
    el.style.setProperty('--imark-diagram-zoom', String(z));
    el.classList.toggle('is-zoomed', z !== 1);
    zoomLabel.textContent = `${Math.round(z * 100)}%`;
  };
  const fullscreen = () => {
    if (markup) openDiagramPreview(uniqueSvg(markup));
  };

  zoomLabel.addEventListener('mousedown', (e) => e.preventDefault());
  zoomLabel.addEventListener('click', (e) => {
    e.stopPropagation();
    setZoom(1);
  });
  tools.append(
    iconButton({ icon: 'zoom-out', label: t('diagram.zoomOut'), onClick: () => setZoom(nextZoom(zoom(), -1)) }).el,
    zoomLabel,
    iconButton({ icon: 'zoom-in', label: t('diagram.zoomIn'), onClick: () => setZoom(nextZoom(zoom(), 1)) }).el,
    iconButton({ icon: 'maximize', label: t('diagram.fullscreen'), onClick: fullscreen }).el,
  );
  if (opts.onEdit) tools.append(iconButton({ icon: 'code', label: t('diagram.edit'), onClick: opts.onEdit }).el);

  canvas.addEventListener('click', (e) => {
    if (!(e.target as Element).closest('svg')) return;
    e.preventDefault();
    e.stopPropagation();
    fullscreen();
  });
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    openMenu(
      [
        { icon: 'maximize', label: t('diagram.fullscreen'), disabled: !markup, action: fullscreen },
        ...(opts.onEdit ? [{ icon: 'code', label: t('diagram.edit'), action: opts.onEdit }] : []),
        'sep',
        { icon: 'copy', label: t('diagram.copySvg'), disabled: !markup, action: () => void navigator.clipboard?.writeText(markup) },
        { icon: 'clipboard', label: t('block.copySource'), action: () => void navigator.clipboard?.writeText(code) },
      ],
      { x: e.clientX, y: e.clientY },
    );
  });
  // Pinch (or Ctrl/Cmd + wheel) zooms the diagram under the pointer.
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom(Math.min(4, Math.max(0.25, zoom() * Math.exp(-e.deltaY * 0.01))));
    },
    { passive: false },
  );

  const draw = async () => {
    const now = ++request;
    const expected = sizes.get(code);
    if (!markup) canvas.style.minHeight = expected ? `${expected.height}px` : '';
    const result = await renderMermaid(code);
    if (now !== request) return;
    canvas.classList.remove('is-loading');
    canvas.style.minHeight = '';
    el.classList.toggle('has-error', result.error !== undefined);
    if (result.error !== undefined) {
      message.textContent = `${t('diagram.error')}\n${result.error}`;
      if (!message.isConnected) el.insertBefore(message, tools);
      // While editing keep showing the last version that worked.
      canvas.classList.toggle('is-stale', !!markup);
    } else {
      message.remove();
      canvas.classList.remove('is-stale');
      markup = result.svg;
      canvas.innerHTML = uniqueSvg(markup);
      if (result.size) {
        el.style.setProperty('--imark-diagram-w', `${result.size.width}px`);
        el.style.setProperty('--imark-diagram-ratio', String(result.size.width / result.size.height));
      }
      requestAnimationFrame(() => {
        const r = canvas.getBoundingClientRect();
        if (r.height) sizes.set(code, { width: r.width, height: r.height });
      });
    }
    showZoom();
    opts.onResize?.();
  };
  showZoom();
  void draw();

  return {
    el,
    update(next, delay = 0) {
      if (next === code) return;
      const z = zooms.get(code);
      if (z !== undefined) zooms.set(next, z);
      code = next;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void draw(), delay);
    },
  };
}

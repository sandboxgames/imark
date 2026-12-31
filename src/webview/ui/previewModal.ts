// Full-screen preview for diagrams and images (Obsidian-style modal) with zoom and pan.
import { t } from '../i18n';
import { parseViewBox } from '../render/diagramSize';
import { h, iconButton } from './dom';

export function openDiagramPreview(svgMarkup: string): void {
  const canvas = h('div', 'imark-diagram-canvas mermaid');
  canvas.innerHTML = svgMarkup;
  const svg = canvas.querySelector('svg');
  let size = parseViewBox(svg?.getAttribute('viewBox'));
  if (svg) {
    if (!size) {
      const r = svg.getBoundingClientRect();
      size = r.width && r.height ? { width: r.width, height: r.height } : null;
    }
    svg.removeAttribute('style');
    svg.setAttribute('width', String(size?.width ?? 800));
    svg.setAttribute('height', String(size?.height ?? 600));
  }
  openModal({ title: t('diagram.title'), canvas, width: size?.width ?? 800, height: size?.height ?? 600, maxFit: 2.5, copy: svgMarkup });
}

export function openImagePreview(src: string, alt: string): void {
  const img = h('img');
  img.alt = alt;
  img.draggable = false;
  img.addEventListener(
    'load',
    () => openModal({ title: alt, canvas: h('div', 'imark-diagram-canvas', img), width: img.naturalWidth || 800, height: img.naturalHeight || 600, maxFit: 1 }),
    { once: true },
  );
  img.src = src;
}

interface PreviewOptions {
  title: string;
  canvas: HTMLElement;
  /** Natural size of the content. */
  width: number;
  height: number;
  /** Largest enlargement when fitting the content into the window. */
  maxFit: number;
  /** Markup offered by the copy button. */
  copy?: string;
}

function openModal({ title, canvas, width: baseW, height: baseH, maxFit, copy }: PreviewOptions): void {
  document.querySelector('.imark-diagram-modal')?.remove();
  const returnFocus = document.activeElement as HTMLElement | null;
  const titleEl = h('div', 'modal-title', title);
  const toolbar = h('div', 'imark-diagram-toolbar');
  const content = h('div', 'modal-content imark-diagram-viewport', canvas);
  const bg = h('div', 'modal-bg');
  bg.style.opacity = '0.85';
  const modal = h('div', 'modal mod-imark-diagram', h('div', 'modal-header', titleEl, toolbar), content);
  const container = h('div', 'modal-container mod-dim imark-diagram-modal', bg, modal);
  container.setAttribute('role', 'dialog');
  container.setAttribute('aria-modal', 'true');
  container.setAttribute('aria-label', title || t('diagram.fullscreen'));
  document.body.appendChild(container);

  let scale = 1;
  let tx = 0;
  let ty = 0;
  const zoomLabel = h('span', 'imark-diagram-zoom');
  const apply = () => {
    canvas.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    zoomLabel.textContent = `${Math.round(scale * 100)}%`;
  };
  const show = (next: number) => {
    scale = next;
    tx = (content.clientWidth - baseW * scale) / 2;
    ty = (content.clientHeight - baseH * scale) / 2;
    apply();
  };
  const fit = () => {
    const next = Math.min((content.clientWidth - 32) / baseW, (content.clientHeight - 32) / baseH, maxFit);
    show(Number.isFinite(next) && next > 0 ? next : 1);
  };
  const zoomAt = (factor: number, cx = content.clientWidth / 2, cy = content.clientHeight / 2) => {
    const next = Math.min(8, Math.max(0.1, scale * factor));
    const k = next / scale;
    tx = cx - (cx - tx) * k;
    ty = cy - (cy - ty) * k;
    scale = next;
    apply();
  };

  const tool = (icon: string, label: string, onClick: () => void) => iconButton({ icon, label, onClick }).el;
  const actual = h('button', 'imark-text-button', '1:1');
  actual.type = 'button';
  actual.title = `${t('diagram.actual')} (1)`;
  actual.setAttribute('aria-label', t('diagram.actual'));
  actual.addEventListener('click', () => show(1));
  toolbar.append(
    tool('zoom-out', `${t('diagram.zoomOut')} (-)`, () => zoomAt(1 / 1.25)),
    zoomLabel,
    tool('zoom-in', `${t('diagram.zoomIn')} (+)`, () => zoomAt(1.25)),
    actual,
    tool('maximize', `${t('diagram.fit')} (0)`, fit),
  );
  if (copy) {
    const button = iconButton({
      icon: 'copy',
      label: t('diagram.copySvg'),
      onClick: () => {
        void navigator.clipboard?.writeText(copy).then(() => {
          button.set({ icon: 'check', label: t('block.copied') });
          window.setTimeout(() => button.set({ icon: 'copy', label: t('diagram.copySvg') }), 1200);
        });
      },
    });
    toolbar.append(button.el);
  }
  toolbar.append(tool('x', `${t('diagram.close')} (Esc)`, () => destroy()));

  // Pan by dragging, zoom with the wheel / pinch, double-click to zoom in.
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  const onMove = (e: MouseEvent) => {
    if (!dragging) return;
    tx += e.clientX - lastX;
    ty += e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    apply();
  };
  const onUp = () => {
    dragging = false;
    content.classList.remove('is-dragging');
  };
  content.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    content.classList.add('is-dragging');
    e.preventDefault();
  });
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
  content.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const rect = content.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * (e.ctrlKey || e.metaKey ? 0.01 : 0.002));
      zoomAt(factor, e.clientX - rect.left, e.clientY - rect.top);
    },
    { passive: false },
  );
  content.addEventListener('dblclick', (e) => {
    const rect = content.getBoundingClientRect();
    zoomAt(1.5, e.clientX - rect.left, e.clientY - rect.top);
  });

  const destroy = () => {
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
    window.removeEventListener('keydown', onKey, true);
    container.remove();
    returnFocus?.focus({ preventScroll: true });
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') destroy();
    else if (e.metaKey || e.ctrlKey || e.altKey) return;
    else if (e.key === '+' || e.key === '=') zoomAt(1.25);
    else if (e.key === '-') zoomAt(1 / 1.25);
    else if (e.key === '0') fit();
    else if (e.key === '1') show(1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener('keydown', onKey, true);
  bg.addEventListener('click', destroy);
  container.tabIndex = -1;
  container.focus();
  requestAnimationFrame(fit);
}

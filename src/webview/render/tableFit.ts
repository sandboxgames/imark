// Decides whether a rendered table needs to break out of the readable line
// width: when its natural (unwrapped) width exceeds the column, the host gets
// `is-wide` so CSS can let it grow towards the editor width and, failing that,
// scroll horizontally. Narrow tables keep their normal left-aligned layout.

export interface TableFitHandle {
  update(): void;
  dispose(): void;
}

interface Fit {
  host: HTMLElement;
  table: HTMLElement;
}

/** Tables to measure in the next frame. All together, or a note with many tables is laid out again for each of them. */
const waiting = new Set<Fit>();
let raf = 0;

function measure() {
  raf = 0;
  const fits = [...waiting]
    .filter(({ host }) => host.isConnected)
    .map(({ host, table }) => ({ host, table, column: host.clientWidth, width: table.style.getPropertyValue('width'), maxWidth: table.style.getPropertyValue('max-width') }))
    .filter(({ column }) => column > 0);
  waiting.clear();
  // Natural width: force max-content for one measurement (the stylesheet uses !important).
  for (const { table } of fits) {
    table.style.setProperty('width', 'max-content', 'important');
    table.style.setProperty('max-width', 'none', 'important');
  }
  const widths = fits.map(({ table }) => table.getBoundingClientRect().width);
  fits.forEach(({ host, table, column, width, maxWidth }, i) => {
    table.style.removeProperty('width');
    table.style.removeProperty('max-width');
    if (width) table.style.setProperty('width', width);
    if (maxWidth) table.style.setProperty('max-width', maxWidth);
    host.classList.toggle('is-wide', widths[i] > column + 1);
    host.style.setProperty('--imark-table-natural-width', `${Math.ceil(widths[i])}px`);
  });
}

export function fitTable(host: HTMLElement, table: HTMLElement): TableFitHandle {
  const fit: Fit = { host, table };
  const schedule = () => {
    waiting.add(fit);
    if (!raf) raf = requestAnimationFrame(measure);
  };
  // Only re-measure when the column width changes; height changes (caused by our
  // own toggling) must not feed back into another measurement.
  let lastWidth = -1;
  const ro =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver((entries) => {
          const w = Math.round(entries[0]?.contentRect.width ?? host.clientWidth);
          if (w === lastWidth) return;
          lastWidth = w;
          schedule();
        })
      : null;
  ro?.observe(host);
  schedule();
  return {
    update: schedule,
    dispose() {
      ro?.disconnect();
      waiting.delete(fit);
    },
  };
}

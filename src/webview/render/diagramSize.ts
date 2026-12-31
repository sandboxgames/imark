// Sizes of rendered diagrams. The display size itself is computed in CSS (see
// imark-ui.css) from the natural size set here, the setting `imark.diagram.size`
// and the zoom factor of the single diagram.

export interface Size {
  width: number;
  height: number;
}

/** Diagram types Mermaid draws larger than needed at our font sizes. */
const TYPE_SCALE: Record<string, number> = { pie: 0.75, gitGraph: 0.9 };

export const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 2.5, 3, 4] as const;

export function nextZoom(zoom: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_STEPS.find((z) => z > zoom + 0.01) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
  return [...ZOOM_STEPS].reverse().find((z) => z < zoom - 0.01) ?? ZOOM_STEPS[0];
}

export function parseViewBox(value: string | null | undefined): Size | null {
  const n = value?.trim().split(/[\s,]+/).map(Number);
  return n && n.length === 4 && n[2] > 0 && n[3] > 0 ? { width: n[2], height: n[3] } : null;
}

/** Natural display size of a diagram, from its viewBox and Mermaid diagram type. */
export function naturalSize(viewBox: string | null | undefined, type: string | null | undefined): Size | null {
  const size = parseViewBox(viewBox);
  if (!size) return null;
  const k = TYPE_SCALE[type ?? ''] ?? 1;
  return { width: Math.round(size.width * k), height: Math.round(size.height * k) };
}

const HEADER = /^(?:\s*---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$))?(?:\s*%%[^\n]*(?:\n|$))*\s*/;

/** First keyword of the diagram source (`flowchart`, `gantt`, ...). */
export function diagramType(code: string): string {
  return /^[\w-]+/.exec(code.replace(HEADER, ''))?.[0] ?? '';
}

/**
 * Gantt charts are drawn for a given width. Ask for the width they will be shown
 * at, so the texts are neither shrunk nor enlarged.
 */
export function withChartWidth(code: string, width: number): string {
  if (diagramType(code) !== 'gantt') return code;
  const front = /^\s*---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(code)?.[0] ?? '';
  return `${front}%%{init: {"gantt": {"useWidth": ${Math.round(width)}}}}%%\n${code.slice(front.length)}`;
}

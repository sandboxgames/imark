// The rendered blocks of the reading view with their source lines: used to scroll
// to a line, to find the line at the top (outline, switching views) and to fold
// headings. Block elements carry `data-line` (see `wrapTopLevelCore`).
import { sectionEndLine, type Heading } from '../markdown/headings';
import { t } from '../i18n';
import { svgIconElement } from './icons';

interface Block {
  el: HTMLElement;
  /** Zero-based first source line. */
  line: number;
  /** Set for headings that have something to fold. */
  fold: { key: string; end: number } | null;
}

export class ReadingBlocks {
  private blocks: Block[] = [];
  private visible: Block[] = [];
  /** Folded headings, by a key that survives a re-render. */
  private folded = new Set<string>();

  constructor(
    private readonly scroller: HTMLElement,
    private readonly sizer: HTMLElement,
    private readonly onChange: () => void,
  ) {}

  /** Collect the blocks after the note has been rendered. */
  refresh(headings: readonly Heading[], lineCount: number): void {
    this.blocks = [];
    let line = 0;
    for (const el of this.sizer.children) {
      if (!(el instanceof HTMLElement) || el.matches('.markdown-preview-pusher, .mod-header, .mod-footer, .footnotes, .footnotes-sep')) continue;
      const own = el.getAttribute('data-line');
      if (own !== null) line = Number(own); // raw HTML blocks belong to the block before them
      this.blocks.push({ el, line, fold: null });
    }
    const byLine = new Map(headings.map((h, i) => [h.line, i]));
    const seen = new Map<string, number>();
    this.blocks.forEach((b, i) => {
      const index = byLine.get(b.line);
      const heading = index === undefined ? null : b.el.querySelector<HTMLElement>(':scope > :is(h1, h2, h3, h4, h5, h6)');
      if (index === undefined || !heading) return;
      const name = `${headings[index].level} ${headings[index].text}`;
      const n = seen.get(name) ?? 0;
      seen.set(name, n + 1);
      const end = sectionEndLine(headings, index, lineCount);
      const next = this.blocks[i + 1];
      if (!next || next.line > end) return;
      b.fold = { key: `${name}#${n}`, end };
      heading.prepend(this.indicator(b));
    });
    this.applyFolds();
  }

  private indicator(b: Block): HTMLElement {
    const el = document.createElement('span');
    el.className = 'heading-collapse-indicator collapse-indicator collapse-icon';
    el.setAttribute('role', 'button');
    el.tabIndex = -1;
    el.appendChild(svgIconElement('right-triangle'));
    el.addEventListener('mousedown', (e) => e.preventDefault());
    el.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.setFolded(b, !this.folded.has(b.fold!.key));
    });
    return el;
  }

  private setFolded(b: Block, fold: boolean): void {
    if (!b.fold) return;
    if (fold) this.folded.add(b.fold.key);
    else this.folded.delete(b.fold.key);
    this.applyFolds();
    this.onChange();
  }

  private applyFolds(): void {
    let until = -1;
    this.visible = [];
    for (const b of this.blocks) {
      const hidden = b.line <= until;
      const folded = !!b.fold && this.folded.has(b.fold.key);
      b.el.classList.toggle('imark-folded', hidden);
      if (b.fold) {
        b.el.firstElementChild?.classList.toggle('is-collapsed', folded);
        const icon = b.el.querySelector(':scope > * > .heading-collapse-indicator');
        icon?.classList.toggle('is-collapsed', folded);
        icon?.setAttribute('aria-label', t(folded ? 'block.unfold' : 'block.fold'));
        icon?.setAttribute('aria-expanded', String(!folded));
      }
      if (hidden) continue;
      this.visible.push(b);
      if (folded) until = b.fold!.end;
    }
  }

  hasFolds(): boolean {
    return this.blocks.some((b) => b.fold && this.folded.has(b.fold.key));
  }

  foldAll(fold: boolean): void {
    this.folded.clear();
    if (fold) for (const b of this.blocks) if (b.fold) this.folded.add(b.fold.key);
    this.applyFolds();
    this.onChange();
  }

  /** Unfold the headings and callouts that hide an element. */
  reveal(el: Element): void {
    for (let content = el.closest('.callout-content'); content; content = content.parentElement!.closest('.callout-content')) {
      const callout = content.parentElement!;
      callout.classList.remove('is-collapsed');
      callout.querySelector(':scope > .callout-title > .callout-fold')?.classList.remove('is-collapsed');
    }
    const own = this.blocks.find((b) => b.el.contains(el));
    if (own?.el.classList.contains('imark-folded')) this.unfold(own.line);
  }

  /** Unfold the headings above a line whose sections contain it. */
  private unfold(line: number): void {
    let changed = false;
    for (const b of this.blocks) {
      if (b.fold && line > b.line && line <= b.fold.end) changed = this.folded.delete(b.fold.key) || changed;
    }
    if (changed) this.applyFolds();
  }

  /** Source line shown `margin` px below the top of the view (-1 when nothing is rendered). */
  topLine(margin = 0): number {
    const list = this.visible;
    if (!list.length) return -1;
    if (this.scroller.scrollTop <= 1 && margin === 0) return 0;
    const y = this.scroller.getBoundingClientRect().top + margin;
    let lo = 0;
    let hi = list.length - 1;
    let hit = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].el.getBoundingClientRect().top <= y + 1) {
        hit = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    const b = list[hit];
    const r = b.el.getBoundingClientRect();
    const span = (list[hit + 1]?.line ?? b.line + 1) - b.line;
    if (span <= 1 || !r.height || b.fold) return b.line;
    const ratio = Math.min(0.999, Math.max(0, (y - r.top) / r.height));
    return b.line + Math.floor(ratio * span);
  }

  /** Scroll so that `line` is `margin` px below the top; unfolds what hides it. */
  scrollToLine(line: number, margin: number, flash = false): void {
    if (line <= 0 && !flash) {
      this.scroller.scrollTop = 0;
      return;
    }
    this.unfold(line);
    let hit = -1;
    this.visible.forEach((b, i) => {
      if (b.line <= line) hit = i;
    });
    const b = this.visible[hit];
    if (!b) return;
    const r = b.el.getBoundingClientRect();
    const next = this.visible[hit + 1];
    let y = r.top;
    if (line > b.line && next) y += (r.height * (line - b.line)) / (next.line - b.line);
    this.scroller.scrollTop += y - this.scroller.getBoundingClientRect().top - margin;
    if (!flash) return;
    const target = b.el.firstElementChild ?? b.el;
    target.classList.remove('is-flashing');
    void (target as HTMLElement).offsetWidth; // restart the animation
    target.classList.add('is-flashing');
    window.setTimeout(() => target.classList.remove('is-flashing'), 1500);
  }
}

import { describe, expect, it } from 'vitest';
import { diagramType, naturalSize, nextZoom, parseViewBox, withChartWidth, ZOOM_STEPS } from '../../src/webview/render/diagramSize';
import { contrast, diagramConfig, diagramThemeVariables, inkOn, mix, parseHex, SERIES, toHex, type DiagramColors } from '../../src/webview/render/diagramTheme';

describe('diagram size', () => {
  it('reads the natural size from the viewBox', () => {
    expect(parseViewBox('0 0 640 480')).toEqual({ width: 640, height: 480 });
    expect(parseViewBox('-8,-8,100.5,20')).toEqual({ width: 100.5, height: 20 });
    for (const bad of [null, '', '0 0 0 10', '0 0 100', 'a b c d']) expect(parseViewBox(bad)).toBeNull();
    expect(naturalSize('0 0 400 200', 'flowchart-v2')).toEqual({ width: 400, height: 200 });
    // Mermaid draws pie charts too large for our text size.
    expect(naturalSize('0 0 400 200', 'pie')!.width).toBeLessThan(400);
  });

  it('zooms in steps and stops at both ends', () => {
    expect(nextZoom(1, 1)).toBe(1.25);
    expect(nextZoom(1, -1)).toBe(0.8);
    expect(nextZoom(1.1, 1)).toBe(1.25); // after pinching
    expect(nextZoom(4, 1)).toBe(ZOOM_STEPS[ZOOM_STEPS.length - 1]);
    expect(nextZoom(0.25, -1)).toBe(ZOOM_STEPS[0]);
  });

  it('finds the type behind front matter, directives and comments', () => {
    expect(diagramType('flowchart LR\n a-->b')).toBe('flowchart');
    expect(diagramType('\n  sequenceDiagram\n')).toBe('sequenceDiagram');
    expect(diagramType('---\ntitle: X\n---\ngantt\n')).toBe('gantt');
    expect(diagramType('%%{init: {"theme": "dark"}}%%\n%% note\nstateDiagram-v2\n')).toBe('stateDiagram-v2');
    expect(diagramType('')).toBe('');
  });

  it('asks for a width in Gantt charts only', () => {
    expect(withChartWidth('flowchart LR', 600)).toBe('flowchart LR');
    expect(withChartWidth('gantt\n a :1d', 600.4)).toBe('%%{init: {"gantt": {"useWidth": 600}}}%%\ngantt\n a :1d');
    expect(withChartWidth('---\ntitle: X\n---\ngantt\n', 600)).toMatch(/^---\ntitle: X\n---\n%%\{init.*\ngantt\n$/);
  });
});

describe('diagram colours', () => {
  const light: DiagramColors = { dark: false, background: [255, 255, 255], text: [34, 34, 34], muted: [92, 92, 92], accent: [138, 92, 245], font: 'sans-serif' };
  const dark: DiagramColors = { dark: true, background: [30, 30, 30], text: [218, 218, 218], muted: [179, 179, 179], accent: [138, 92, 245], font: 'sans-serif' };

  it('converts and mixes colours', () => {
    expect(toHex(parseHex('#8a5cf5'))).toBe('#8a5cf5');
    expect(mix([0, 0, 0], [100, 200, 50], 0.5)).toEqual([50, 100, 25]);
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 1);
    expect(inkOn([255, 235, 150])[0]).toBeLessThan(100);
    expect(inkOn([20, 40, 120])).toEqual([255, 255, 255]);
  });

  it.each([
    ['light', light],
    ['dark', dark],
  ])('keeps the text on nodes and notes readable (%s)', (_name, colors) => {
    const vars = diagramThemeVariables(colors) as Record<string, string>;
    for (const [ink, fill] of [
      ['nodeTextColor', 'mainBkg'],
      ['noteTextColor', 'noteBkgColor'],
      ['actorTextColor', 'actorBkg'],
      ['labelTextColor', 'labelBoxBkgColor'],
      ['signalTextColor', 'background'],
    ]) {
      expect(contrast(parseHex(vars[ink]), parseHex(vars[fill])), `${ink} on ${fill}`).toBeGreaterThan(4.5);
    }
    // Lines have to stand out from the page, too.
    expect(contrast(parseHex(vars.lineColor), parseHex(vars.background))).toBeGreaterThan(3);
  });

  it('uses the same series colours for every chart', () => {
    for (const colors of [light, dark]) {
      const vars = diagramThemeVariables(colors) as Record<string, string>;
      const series = SERIES[colors.dark ? 'dark' : 'light'];
      for (const [i, color] of series.entries()) expect(vars[`pie${i + 1}`], `pie${i + 1}`).toBe(color);
    }
    expect(new Set(SERIES.light).size).toBe(SERIES.light.length);
  });

  it('draws all diagram types with texts of about the same size', () => {
    const config = diagramConfig(light) as Record<string, Record<string, unknown>>;
    const sizes = Object.values(config).flatMap((v) => Object.entries(v ?? {}).filter(([k, n]) => /fontSize$/i.test(k) && typeof n === 'number'));
    expect(sizes.length).toBeGreaterThan(8);
    for (const [name, size] of sizes) {
      expect(size, name).toBeGreaterThanOrEqual(12);
      expect(size, name).toBeLessThanOrEqual(16);
    }
    expect((diagramThemeVariables(light) as Record<string, string>).fontSize).toBe('14px');
  });
});

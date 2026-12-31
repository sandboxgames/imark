// Mermaid colours derived from the active theme: neutral surfaces tinted with the
// theme's accent colour, plus one fixed, colour-blind-checked series palette per
// variant for charts (pie, xychart, git graph, mind map, timeline ...).

export type RGB = [number, number, number];

export interface DiagramColors {
  dark: boolean;
  background: RGB;
  text: RGB;
  muted: RGB;
  accent: RGB;
  /** CSS font-family list. */
  font: string;
}

/** Categorical colours in fixed order; neighbours stay distinguishable with colour vision deficiencies. */
export const SERIES = {
  light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
} as const;

const RED = { light: '#d9363b', dark: '#f0686b' } as const;
const YELLOW = { light: '#f2a600', dark: '#d9a441' } as const;

export function parseHex(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function toHex([r, g, b]: RGB): string {
  return `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
}

/** `a` with `amount` (0–1) of `b` mixed in. */
export function mix(a: RGB, b: RGB, amount: number): RGB {
  return [0, 1, 2].map((i) => a[i] * (1 - amount) + b[i] * amount) as RGB;
}

function luminance(c: RGB): number {
  const [r, g, b] = c.map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: RGB, b: RGB): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const INK: RGB = [26, 26, 26];
const PAPER: RGB = [255, 255, 255];

/** Black or white, whichever is easier to read on `fill`. */
export function inkOn(fill: RGB): RGB {
  return contrast(fill, INK) >= contrast(fill, PAPER) ? INK : PAPER;
}

export function diagramThemeVariables(c: DiagramColors): Record<string, unknown> {
  const variant = c.dark ? 'dark' : 'light';
  const { background: bg, text, muted, accent } = c;
  const series = SERIES[variant].map(parseHex);
  const red = parseHex(RED[variant]);
  const yellow = parseHex(YELLOW[variant]);
  const on = (color: RGB, amount: number) => toHex(mix(bg, color, amount));
  const ink = toHex(text);
  const surface = toHex(bg);

  const node = on(accent, c.dark ? 0.16 : 0.09);
  const nodeBorder = on(accent, 0.6);
  const line = toHex(mix(mix(bg, text, 0.55), muted, 0.4));
  const soft = on(text, 0.05);
  const softBorder = on(text, 0.2);

  const vars: Record<string, unknown> = {
    darkMode: c.dark,
    background: surface,
    fontFamily: c.font,
    fontSize: '14px',
    useGradient: false,
    dropShadow: 'none',

    primaryColor: node,
    primaryBorderColor: nodeBorder,
    primaryTextColor: ink,
    secondaryColor: soft,
    secondaryBorderColor: softBorder,
    secondaryTextColor: ink,
    tertiaryColor: on(text, 0.03),
    tertiaryBorderColor: softBorder,
    tertiaryTextColor: ink,
    textColor: ink,
    titleColor: ink,
    lineColor: line,
    arrowheadColor: line,
    mainBkg: node,
    nodeBkg: node,
    nodeBorder,
    nodeTextColor: ink,
    clusterBkg: on(text, 0.03),
    clusterBorder: softBorder,
    defaultLinkColor: line,
    edgeLabelBackground: surface,
    noteBkgColor: on(yellow, c.dark ? 0.16 : 0.14),
    noteBorderColor: on(yellow, 0.5),
    noteTextColor: ink,
    errorBkgColor: on(red, 0.12),
    errorTextColor: ink,

    // Sequence
    actorBkg: node,
    actorBorder: nodeBorder,
    actorTextColor: ink,
    actorLineColor: on(text, 0.28),
    signalColor: line,
    signalTextColor: ink,
    labelBoxBkgColor: soft,
    labelBoxBorderColor: softBorder,
    labelTextColor: ink,
    loopTextColor: ink,
    activationBkgColor: on(accent, 0.3),
    activationBorderColor: nodeBorder,
    sequenceNumberColor: surface,
    rectBkgColor: soft,

    // State, class, ER, requirement
    stateBkg: node,
    stateLabelColor: ink,
    transitionColor: line,
    transitionLabelColor: ink,
    labelBackgroundColor: surface,
    compositeBackground: on(text, 0.03),
    compositeTitleBackground: soft,
    compositeBorder: softBorder,
    altBackground: on(text, 0.06),
    specialStateColor: line,
    innerEndBackground: line,
    classText: ink,
    rowOdd: on(text, 0.02),
    rowEven: on(text, 0.06),
    attributeBackgroundColorOdd: on(text, 0.02),
    attributeBackgroundColorEven: on(text, 0.06),
    personBkg: node,
    personBorder: nodeBorder,
    requirementBackground: node,
    requirementBorderColor: nodeBorder,
    requirementTextColor: ink,
    relationColor: line,
    relationLabelBackground: surface,
    relationLabelColor: ink,

    // Gantt (sections are painted with 20 % opacity)
    sectionBkgColor: on(text, 0.25),
    altSectionBkgColor: surface,
    sectionBkgColor2: on(text, 0.25),
    excludeBkgColor: on(text, 0.08),
    gridColor: on(text, 0.16),
    taskBkgColor: on(accent, 0.3),
    taskBorderColor: on(accent, 0.65),
    activeTaskBkgColor: on(accent, 0.5),
    activeTaskBorderColor: on(accent, 0.9),
    doneTaskBkgColor: on(text, 0.12),
    doneTaskBorderColor: on(text, 0.3),
    critBkgColor: on(red, 0.28),
    critBorderColor: on(red, 0.8),
    todayLineColor: toHex(red),
    vertLineColor: toHex(series[0]),
    taskTextColor: ink,
    taskTextLightColor: ink,
    taskTextDarkColor: ink,
    taskTextOutsideColor: ink,
    taskTextClickableColor: toHex(contrast(accent, bg) >= 3 ? accent : text),

    // Pie: 2px gaps in the background colour separate the slices.
    pieTitleTextSize: '20px',
    pieTitleTextColor: ink,
    pieSectionTextSize: '16px',
    pieSectionTextColor: ink,
    pieLegendTextSize: '16px',
    pieLegendTextColor: ink,
    pieStrokeColor: surface,
    pieStrokeWidth: '2px',
    pieOuterStrokeWidth: '0px',
    pieOuterStrokeColor: surface,
    pieOpacity: '1',

    // Quadrant
    quadrant1Fill: on(accent, 0.1),
    quadrant2Fill: on(text, 0.05),
    quadrant3Fill: on(text, 0.02),
    quadrant4Fill: on(text, 0.05),
    quadrant1TextFill: toHex(muted),
    quadrant2TextFill: toHex(muted),
    quadrant3TextFill: toHex(muted),
    quadrant4TextFill: toHex(muted),
    quadrantPointFill: toHex(series[0]),
    quadrantPointTextFill: ink,
    quadrantXAxisTextFill: ink,
    quadrantYAxisTextFill: ink,
    quadrantInternalBorderStrokeFill: softBorder,
    quadrantExternalBorderStrokeFill: softBorder,
    quadrantTitleFill: ink,

    xyChart: {
      backgroundColor: surface,
      titleColor: ink,
      dataLabelColor: ink,
      xAxisTitleColor: ink,
      xAxisLabelColor: toHex(mix(text, muted, 0.6)),
      xAxisTickColor: softBorder,
      xAxisLineColor: softBorder,
      yAxisTitleColor: ink,
      yAxisLabelColor: toHex(mix(text, muted, 0.6)),
      yAxisTickColor: softBorder,
      yAxisLineColor: softBorder,
      plotColorPalette: SERIES[variant].join(', '),
    },
    radar: {
      axisColor: softBorder,
      axisStrokeWidth: 1,
      axisLabelFontSize: 12,
      graticuleColor: on(text, 0.4),
      graticuleOpacity: 0.15,
      graticuleStrokeWidth: 1,
      curveOpacity: 0.35,
      curveStrokeWidth: 2,
      legendBoxSize: 12,
      legendFontSize: 13,
    },

    // Architecture
    archEdgeColor: line,
    archEdgeArrowColor: line,
    archGroupBorderColor: softBorder,

    // Event modelling
    emUiFill: surface,
    emUiStroke: softBorder,
    emProcessorFill: on(series[6], 0.25),
    emProcessorStroke: on(series[6], 0.7),
    emReadModelFill: on(series[5], 0.22),
    emReadModelStroke: on(series[5], 0.7),
    emCommandFill: on(series[0], 0.22),
    emCommandStroke: on(series[0], 0.7),
    emEventFill: on(series[1], 0.25),
    emEventStroke: on(series[1], 0.7),
    emSwimlaneBackgroundOdd: on(text, 0.03),
    emSwimlaneBackgroundStroke: softBorder,

    // Git graph labels
    commitLabelColor: ink,
    commitLabelBackground: soft,
    commitLabelFontSize: '11px',
    tagLabelColor: ink,
    tagLabelBackground: node,
    tagLabelBorder: nodeBorder,
    tagLabelFontSize: '11px',
    branchLabelColor: ink,
  };

  // Fills for mind maps, timelines, kanban boards and journeys: soft tints with normal text.
  const tint = c.dark ? 0.32 : 0.22;
  for (let i = 0; i < 12; i++) {
    const color = series[i % series.length];
    vars[`cScale${i}`] = on(color, tint);
    vars[`cScalePeer${i}`] = on(color, 0.55);
    vars[`cScaleInv${i}`] = toHex(color);
    vars[`cScaleLabel${i}`] = ink;
    vars[`pie${i + 1}`] = toHex(color);
  }
  series.forEach((color, i) => {
    vars[`fillType${i}`] = on(color, tint);
    vars[`git${i}`] = toHex(color);
    vars[`gitInv${i}`] = surface;
    vars[`gitBranchLabel${i}`] = toHex(inkOn(color));
    vars[`venn${i + 1}`] = toHex(color);
  });
  return vars;
}

/** Options of single diagram types that belong to the look (fonts, sizes, spacing). */
export function diagramConfig(c: DiagramColors): Record<string, unknown> {
  const variant = c.dark ? 'dark' : 'light';
  const font = c.font;
  const series = SERIES[variant].map(parseHex);
  const tinted = series.map((s) => toHex(mix(c.background, s, c.dark ? 0.32 : 0.22)));
  return {
    fontFamily: font,
    fontSize: 14,
    flowchart: { htmlLabels: true, nodeSpacing: 42, rankSpacing: 46, padding: 12, subGraphTitleMargin: { top: 4, bottom: 8 } },
    sequence: {
      actorFontFamily: font,
      noteFontFamily: font,
      messageFontFamily: font,
      actorFontSize: 14,
      noteFontSize: 13,
      messageFontSize: 13,
      width: 130,
      height: 48,
      actorMargin: 48,
      mirrorActors: false,
    },
    gantt: { fontSize: 12, sectionFontSize: 13, barHeight: 24, barGap: 6, topPadding: 48, leftPadding: 90, gridLineStartPadding: 36 },
    er: { fontSize: 13 },
    journey: { sectionFills: tinted, sectionColours: tinted.map(() => toHex(c.text)), actorColours: [...SERIES[variant]], taskFontFamily: font, taskFontSize: 13 },
    xyChart: {
      width: 640,
      height: 380,
      titleFontSize: 16,
      xAxis: { labelFontSize: 12, titleFontSize: 13, tickWidth: 1, axisLineWidth: 1 },
      yAxis: { labelFontSize: 12, titleFontSize: 13, tickWidth: 1, axisLineWidth: 1 },
    },
    quadrantChart: { chartWidth: 440, chartHeight: 440, titleFontSize: 16, quadrantLabelFontSize: 13, xAxisLabelFontSize: 13, yAxisLabelFontSize: 13, pointLabelFontSize: 12 },
  };
}

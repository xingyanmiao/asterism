// Side-notch strip and fixed expanded panel geometry; zero DOM imports.
import type { QuotaDisplay } from "@agent-hud/ui/format";
import type { StripMetrics } from "../geometry.ts";
import {
  meterLabel,
  type HUDConfig,
  type HUDEdge,
  type HUDVendor,
} from "../model.ts";
import {
  isRingStyle,
  simpleLogoSize,
  simpleRingSpec,
  usageArcs,
  type UsageStyle,
} from "../usage-meter/arcs.ts";
import { markWindows } from "../usage-meter/mark-windows.ts";
import { estimateLabelWidth } from "./side-notch-label.ts";
import { SIDE_NOTCH_FLOAT_GAP } from "./simple-panel.ts";

export const SIMPLE_SIZE_MIN = 20;
export const SIMPLE_SIZE_MAX = 60;
export const SIMPLE_GAP_SCALE_MIN = 0.1;
export const SIMPLE_GAP_SCALE_MAX = 0.6;

/** Side-notch narrow strip bounds: 24px+ icons, 2–8px cross-axis padding per side. */
export const SIDE_NOTCH_ICON_MIN = 24;
export const SIDE_NOTCH_PAD_MIN = 8;
export const SIDE_NOTCH_STRIP_PAD_MIN = 2;
export const SIDE_NOTCH_STRIP_PAD_DEFAULT = 4;
export const SIDE_NOTCH_STRIP_PAD_MAX = 8;
export const SIDE_NOTCH_RADIUS_MAX = 14;

/** Fixed expanded panel visual metrics (independent of narrow-strip sliders). */
export const SIDE_NOTCH_EXPANDED_MARK_V = 30;
export const SIDE_NOTCH_EXPANDED_FONT_V = 12;
export const SIDE_NOTCH_EXPANDED_MIN_LABEL = 52;
export const SIDE_NOTCH_EXPANDED_MARK_H = 28;
export const SIDE_NOTCH_EXPANDED_FONT_H = 12;
export const SIDE_NOTCH_EXPANDED_CELL_H = 48;
export const SIDE_NOTCH_EXPANDED_SINGLE_CELL_H = 45;
export const SIDE_NOTCH_PEEK_SCALE = 1.25;

const clamp = (value: number, low: number, high: number) =>
  Math.max(low, Math.min(high, Number.isFinite(value) ? value : low));

const isHorizontal = (edge: HUDEdge) => edge === "top" || edge === "bottom";

/** Icon diameter of the folded side-notch narrow strip for a given `simpleSize`. */
export function sideNotchIconSize(simpleSize: number): number {
  const size = clamp(simpleSize, SIMPLE_SIZE_MIN, SIMPLE_SIZE_MAX);
  return Math.max(SIDE_NOTCH_ICON_MIN, Math.round(size * 0.55));
}

/** Clamped per-side cross-axis padding (protrusion) of the folded narrow strip. */
export function sideNotchStripPad(simpleStripPad?: number): number {
  return clamp(
    Math.round(simpleStripPad ?? SIDE_NOTCH_STRIP_PAD_DEFAULT),
    SIDE_NOTCH_STRIP_PAD_MIN,
    SIDE_NOTCH_STRIP_PAD_MAX,
  );
}

export interface SideNotchNarrowStripSpec {
  mark: number;
  gap: number;
  alongPad: number;
  crossPad: number;
  deep: number;
  radius: number;
}

export type SideNotchNarrowConfig = Pick<
  HUDConfig,
  "simpleSize" | "simpleGapScale"
> &
  Partial<Pick<HUDConfig, "simpleStripPad">>;

/** Folded narrow strip metrics derived from the three user sliders. */
export function sideNotchNarrowStripSpec(
  config: SideNotchNarrowConfig,
): SideNotchNarrowStripSpec {
  const size = clamp(config.simpleSize, SIMPLE_SIZE_MIN, SIMPLE_SIZE_MAX);
  const gapScale = clamp(
    config.simpleGapScale,
    SIMPLE_GAP_SCALE_MIN,
    SIMPLE_GAP_SCALE_MAX,
  );
  const mark = sideNotchIconSize(size);
  const gap = Math.max(6, Math.round(Math.round(size * gapScale) * 0.85));
  const alongPad = Math.max(SIDE_NOTCH_PAD_MIN, Math.round(mark * 0.33));
  const crossPad = sideNotchStripPad(config.simpleStripPad);
  const deep = mark + crossPad * 2;
  const radius = Math.min(
    SIDE_NOTCH_RADIUS_MAX,
    Math.round(crossPad + mark * 0.35),
    Math.round(deep / 2),
  );
  return { mark, gap, alongPad, crossPad, deep, radius };
}

export interface SideNotchBoxSize {
  width: number;
  height: number;
  /** Span along the screen edge (height when vertical, width when horizontal). */
  length: number;
  /** Protrusion from the screen edge (width when vertical, height when horizontal). */
  depth: number;
}

/** Exact width and height of the folded side-notch narrow strip for `count` icons. */
export function sideNotchNarrowStripSize(
  edge: HUDEdge,
  count: number,
  config: SideNotchNarrowConfig,
): SideNotchBoxSize {
  const n = Math.max(0, Math.floor(count));
  const spec = sideNotchNarrowStripSpec(config);
  const length =
    n > 0 ? spec.alongPad * 2 + n * spec.mark + (n - 1) * spec.gap : spec.deep;
  const depth = spec.deep;
  return isHorizontal(edge)
    ? { width: length, height: depth, length, depth }
    : { width: depth, height: length, length, depth };
}

export const SIDE_NOTCH_BASE_SIZE = 22;

function expandedFitLength(edge: HUDEdge, n: number): number {
  if (isHorizontal(edge))
    return n <= 1
      ? SIDE_NOTCH_EXPANDED_SINGLE_CELL_H + 16
      : 16 + n * SIDE_NOTCH_EXPANDED_CELL_H + (n - 1) * 4;
  return (
    22 + Math.max(1, n) * SIDE_NOTCH_EXPANDED_MARK_V + Math.max(0, n - 1) * 8
  );
}

/** Fixed expanded span: strip length at default icon size and max spacing,
 * grown only to fit the icons. Ignores the current sliders. */
export function sideNotchMaxStripLength(
  count: number,
  edge: HUDEdge = "right",
): number {
  const n = Math.max(0, Math.floor(count));
  const base = sideNotchNarrowStripSpec({
    simpleSize: SIDE_NOTCH_BASE_SIZE,
    simpleGapScale: SIMPLE_GAP_SCALE_MAX,
  });
  const strip =
    n > 0
      ? base.alongPad * 2 + n * base.mark + (n - 1) * base.gap
      : base.alongPad * 2 + base.mark;
  return Math.max(strip, expandedFitLength(edge, n));
}

export interface SideNotchExpandedSizeOptions {
  showsNumbers?: boolean;
  simpleStyle?: UsageStyle;
  maxLabelWidth?: number;
}

/**
 * Fixed expanded panel dimensions for `edge` and `count` icons:
 * - Primary axis (`height` vertical / `width` horizontal) === `sideNotchMaxStripLength(count)`.
 * - Cross axis holds the enlarged icons and figure labels (e.g. "-¥0.02", "免费") with margin.
 */
export function sideNotchExpandedSize(
  edge: HUDEdge,
  count: number,
  options?: SideNotchExpandedSizeOptions,
): SideNotchBoxSize {
  const horizontal = isHorizontal(edge);
  const style = options?.simpleStyle ?? "segments";
  const numbers = style === "numbers" || options?.showsNumbers !== false;
  const length = sideNotchMaxStripLength(count, edge);
  if (horizontal) {
    const barHeight = style === "bars" ? 12 : 0;
    const textHeight = numbers
      ? Math.ceil(SIDE_NOTCH_EXPANDED_FONT_H * 1.35)
      : 0;
    const figureHeight =
      textHeight + barHeight + (textHeight > 0 && barHeight > 0 ? 3 : 0);
    const depth =
      8 +
      SIDE_NOTCH_EXPANDED_MARK_H +
      (figureHeight > 0 ? 4 + figureHeight : 0) +
      8 +
      SIDE_NOTCH_FLOAT_GAP;
    return { width: length, height: depth, length, depth };
  }
  const bar =
    style === "bars" ? Math.round(SIDE_NOTCH_EXPANDED_MARK_V * 1.09) : 0;
  const label = numbers
    ? Math.max(
        SIDE_NOTCH_EXPANDED_MIN_LABEL,
        Math.ceil(options?.maxLabelWidth ?? 0),
      )
    : 0;
  const padLeft = 12;
  const padRight = numbers ? 14 : 12;
  const labelGap = 10;
  const depth =
    padLeft +
    SIDE_NOTCH_EXPANDED_MARK_V +
    (bar ? labelGap + bar : 0) +
    (numbers ? labelGap + label : 0) +
    padRight +
    SIDE_NOTCH_FLOAT_GAP;
  return { width: depth, height: length, length, depth };
}

/**
 * Full `StripMetrics` for the fixed-size side-notch expanded panel.
 * Rows (vertical) or columns (horizontal) are evenly distributed across the
 * fixed max-spacing length so there is no shrinkage or dead space.
 */
export function sideNotchExpandedMetrics(
  config: HUDConfig,
  vendors: HUDVendor[],
  display?: QuotaDisplay,
  measureText: (text: string, size: number) => number = estimateLabelWidth,
): StripMetrics {
  const horizontal = isHorizontal(config.edge);
  const n = vendors.length;
  const style = config.simpleStyle;
  const ringed = isRingStyle(style);
  const numbers = style === "numbers" || config.showsNumbers;
  const mark = horizontal
    ? SIDE_NOTCH_EXPANDED_MARK_H
    : SIDE_NOTCH_EXPANDED_MARK_V;
  const font = horizontal
    ? SIDE_NOTCH_EXPANDED_FONT_H
    : SIDE_NOTCH_EXPANDED_FONT_V;
  const logo = Math.round(
    style === "rings"
      ? simpleLogoSize(
          mark,
          usageArcs(
            "rings",
            Math.max(
              1,
              ...vendors.map((v) => markWindows(v, config.panelLayout).length),
            ),
            simpleRingSpec(mark, config.ringWidth),
          ),
        )
      : mark * (ringed ? 0.55 : 0.68),
  );
  const bar =
    style === "bars" ? (horizontal ? 36 : Math.round(mark * 1.09)) : 0;
  const labelGap = horizontal ? 4 : 10;
  const labels = vendors.map((v) =>
    numbers ? measureText(meterLabel(v, display), font) : 0,
  );
  const sampleMax = numbers
    ? Math.max(
        SIDE_NOTCH_EXPANDED_MIN_LABEL,
        measureText("-¥0.02", font),
        measureText("免费", font),
      )
    : 0;
  const maxLabel = numbers ? Math.max(sampleMax, ...labels) : 0;
  const fixed = sideNotchExpandedSize(config.edge, n, {
    showsNumbers: config.showsNumbers,
    simpleStyle: style,
    maxLabelWidth: maxLabel,
  });
  // Never shorter than the folded strip, so expanding never looks shrunk.
  const length = Math.max(
    fixed.length,
    sideNotchNarrowStripSize(config.edge, n, config).length,
  );
  const box = horizontal
    ? { ...fixed, width: length, length }
    : { ...fixed, height: length, length };

  if (horizontal) {
    const cellWidth =
      n <= 1 ? SIDE_NOTCH_EXPANDED_SINGLE_CELL_H : SIDE_NOTCH_EXPANDED_CELL_H;
    const padLeft = n <= 1 ? Math.floor((box.width - cellWidth) / 2) : 8;
    const padRight = n <= 1 ? box.width - padLeft - cellWidth : 8;
    const gap =
      n > 1 ? (box.width - padLeft - padRight - n * cellWidth) / (n - 1) : 0;
    const centers = vendors.map((_, i) =>
      n <= 1 ? box.width / 2 : padLeft + cellWidth / 2 + i * (cellWidth + gap),
    );
    return {
      width: box.width,
      height: box.height,
      gap,
      logo,
      mark,
      font,
      labelGap,
      label: cellWidth,
      bar,
      padding: { top: 8, right: padRight, bottom: 8, left: padLeft },
      radius: SIDE_NOTCH_RADIUS_MAX,
      centers,
      sideNotch: true,
      cellWidth,
    };
  }

  const padTop = n <= 1 ? Math.floor((box.height - mark) / 2) : 11;
  const padBottom = n <= 1 ? box.height - padTop - mark : 11;
  const gap =
    n > 1 ? (box.height - padTop - padBottom - n * mark) / (n - 1) : 0;
  const centers = vendors.map((_, i) =>
    n <= 1 ? box.height / 2 : padTop + mark / 2 + i * (mark + gap),
  );
  return {
    width: box.width,
    height: box.height,
    gap,
    logo,
    mark,
    font,
    labelGap,
    label: maxLabel,
    bar,
    padding: {
      top: padTop,
      right: numbers ? 14 : 12,
      bottom: padBottom,
      left: 12,
    },
    radius: SIDE_NOTCH_RADIUS_MAX,
    centers,
    sideNotch: true,
  };
}

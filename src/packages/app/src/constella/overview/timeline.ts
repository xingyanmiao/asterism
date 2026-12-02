/**
 * 星汇 Constella · 泳道时间轴缩放/平移与刻度计算（纯函数模块）
 */

export const MIN_TIMELINE_SPAN_MS = 5_000; // 最小视野 5 秒（约 1s 一格）
export const MAX_TIMELINE_SPAN_MS = 48 * 60 * 60 * 1000; // 最大视野 48 小时
export const SINGLE_EVENT_SPAN_MS = 60_000; // 单点默认视野 1 分钟
export const ZOOM_STEP_FACTOR = 1.6; // 「−」「+」单次阶梯缩放倍率

const LN_MIN_SPAN = Math.log(MIN_TIMELINE_SPAN_MS);
const LN_MAX_SPAN = Math.log(MAX_TIMELINE_SPAN_MS);
const LN_SPAN_RANGE = LN_MAX_SPAN - LN_MIN_SPAN;

const FIT_PADDING_RATIO = 0.08;
const MIN_DOT_GAP_PX = 16;

export interface TimeViewport {
  startMs: number;
  endMs: number;
}

export interface TimelineBounds {
  minMs: number;
  maxMs: number;
}

export interface TimelineTick {
  timeMs: number;
  pct: number;
  label: string;
  isDayBoundary: boolean;
}

export interface RawPositionedEvent<T> {
  item: T;
  timeMs: number;
  rawPct: number;
}

export interface SpreadPositionedEvent<T> {
  item: T;
  timeMs: number;
  rawPct: number;
  pct: number;
}

interface TickStepSpec {
  stepMs: number;
  kind: "second" | "minute" | "hour" | "day";
  unitCount: number;
  minGapPx: number;
}

const TICK_STEPS: readonly TickStepSpec[] = [
  { stepMs: 1_000, kind: "second", unitCount: 1, minGapPx: 88 },
  { stepMs: 2_000, kind: "second", unitCount: 2, minGapPx: 88 },
  { stepMs: 5_000, kind: "second", unitCount: 5, minGapPx: 88 },
  { stepMs: 10_000, kind: "second", unitCount: 10, minGapPx: 88 },
  { stepMs: 15_000, kind: "second", unitCount: 15, minGapPx: 88 },
  { stepMs: 30_000, kind: "second", unitCount: 30, minGapPx: 88 },
  { stepMs: 60_000, kind: "minute", unitCount: 1, minGapPx: 76 },
  { stepMs: 2 * 60_000, kind: "minute", unitCount: 2, minGapPx: 76 },
  { stepMs: 5 * 60_000, kind: "minute", unitCount: 5, minGapPx: 76 },
  { stepMs: 10 * 60_000, kind: "minute", unitCount: 10, minGapPx: 76 },
  { stepMs: 15 * 60_000, kind: "minute", unitCount: 15, minGapPx: 76 },
  { stepMs: 30 * 60_000, kind: "minute", unitCount: 30, minGapPx: 76 },
  { stepMs: 3_600_000, kind: "hour", unitCount: 1, minGapPx: 76 },
  { stepMs: 2 * 3_600_000, kind: "hour", unitCount: 2, minGapPx: 76 },
  { stepMs: 3 * 3_600_000, kind: "hour", unitCount: 3, minGapPx: 76 },
  { stepMs: 6 * 3_600_000, kind: "hour", unitCount: 6, minGapPx: 76 },
  { stepMs: 12 * 3_600_000, kind: "hour", unitCount: 12, minGapPx: 76 },
  { stepMs: 24 * 3_600_000, kind: "day", unitCount: 1, minGapPx: 84 },
];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function extractTimelineBounds(
  timesMs: readonly number[],
): TimelineBounds | null {
  let minMs = Number.POSITIVE_INFINITY;
  let maxMs = Number.NEGATIVE_INFINITY;
  for (const t of timesMs) {
    if (!Number.isFinite(t)) continue;
    if (t < minMs) minMs = t;
    if (t > maxMs) maxMs = t;
  }
  if (!Number.isFinite(minMs) || !Number.isFinite(maxMs)) {
    return null;
  }
  return { minMs, maxMs };
}

export function computeFitViewport(bounds: TimelineBounds): TimeViewport {
  const rawSpan = bounds.maxMs - bounds.minMs;
  if (rawSpan <= 0) {
    const half = SINGLE_EVENT_SPAN_MS / 2;
    return { startMs: bounds.minMs - half, endMs: bounds.minMs + half };
  }

  const paddedSpan = rawSpan * (1 + FIT_PADDING_RATIO * 2);
  if (paddedSpan <= MIN_TIMELINE_SPAN_MS) {
    const mid = (bounds.minMs + bounds.maxMs) / 2;
    const half = MIN_TIMELINE_SPAN_MS / 2;
    return { startMs: mid - half, endMs: mid + half };
  }

  if (paddedSpan >= MAX_TIMELINE_SPAN_MS) {
    if (rawSpan >= MAX_TIMELINE_SPAN_MS) {
      const rightPad = MAX_TIMELINE_SPAN_MS * 0.04;
      const endMs = bounds.maxMs + rightPad;
      return { startMs: endMs - MAX_TIMELINE_SPAN_MS, endMs };
    }
    const mid = (bounds.minMs + bounds.maxMs) / 2;
    const half = MAX_TIMELINE_SPAN_MS / 2;
    return { startMs: mid - half, endMs: mid + half };
  }

  const pad = rawSpan * FIT_PADDING_RATIO;
  return { startMs: bounds.minMs - pad, endMs: bounds.maxMs + pad };
}

export function clampViewport(
  viewport: TimeViewport,
  bounds: TimelineBounds,
): TimeViewport {
  const rawSpan = viewport.endMs - viewport.startMs;
  const span = Math.max(
    MIN_TIMELINE_SPAN_MS,
    Math.min(
      MAX_TIMELINE_SPAN_MS,
      Number.isFinite(rawSpan) && rawSpan > 0 ? rawSpan : SINGLE_EVENT_SPAN_MS,
    ),
  );
  // 允许自由平移，但确保记录范围不会完全滑出视野而迷失
  const minStart = bounds.minMs - span * 0.9;
  const maxStart = bounds.maxMs - span * 0.1;
  const startMs = Math.max(minStart, Math.min(maxStart, viewport.startMs));
  return { startMs, endMs: startMs + span };
}

export function zoomViewportAt(
  viewport: TimeViewport,
  bounds: TimelineBounds,
  anchorRatio: number,
  zoomFactor: number,
): TimeViewport {
  const ratio = Math.max(0, Math.min(1, anchorRatio));
  const curSpan = Math.max(1, viewport.endMs - viewport.startMs);
  const nextSpan = Math.max(
    MIN_TIMELINE_SPAN_MS,
    Math.min(MAX_TIMELINE_SPAN_MS, curSpan * zoomFactor),
  );
  const anchorMs = viewport.startMs + curSpan * ratio;
  const nextStart = anchorMs - nextSpan * ratio;
  return clampViewport(
    { startMs: nextStart, endMs: nextStart + nextSpan },
    bounds,
  );
}

/**
 * 将当前视野跨度对数映射到 [0, 1]（0 = 最左 48 小时，1 = 最右 5 秒）。
 */
export function spanMsToSlider(spanMs: number): number {
  if (!Number.isFinite(spanMs) || spanMs <= 0) return 0;
  if (spanMs >= MAX_TIMELINE_SPAN_MS) return 0;
  if (spanMs <= MIN_TIMELINE_SPAN_MS) return 1;
  const ratio = (LN_MAX_SPAN - Math.log(spanMs)) / LN_SPAN_RANGE;
  return Math.max(0, Math.min(1, ratio));
}

/**
 * 将滑杆位置 [0, 1] 反向对数映射到视野跨度（毫秒）。
 */
export function sliderToSpanMs(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return MAX_TIMELINE_SPAN_MS;
  if (value >= 1) return MIN_TIMELINE_SPAN_MS;
  const span = Math.exp(LN_MAX_SPAN - value * LN_SPAN_RANGE);
  return Math.max(MIN_TIMELINE_SPAN_MS, Math.min(MAX_TIMELINE_SPAN_MS, span));
}

/**
 * 缩放到指定视野跨度，默认以当前视野中心（0.5）为锚点。
 */
export function zoomViewportToSpan(
  viewport: TimeViewport,
  bounds: TimelineBounds,
  targetSpanMs: number,
  anchorRatio = 0.5,
): TimeViewport {
  const ratio = Math.max(0, Math.min(1, anchorRatio));
  const curSpan = Math.max(1, viewport.endMs - viewport.startMs);
  const nextSpan = Math.max(
    MIN_TIMELINE_SPAN_MS,
    Math.min(
      MAX_TIMELINE_SPAN_MS,
      Number.isFinite(targetSpanMs) && targetSpanMs > 0
        ? targetSpanMs
        : curSpan,
    ),
  );
  const anchorMs = viewport.startMs + curSpan * ratio;
  const nextStart = anchorMs - nextSpan * ratio;
  return clampViewport(
    { startMs: nextStart, endMs: nextStart + nextSpan },
    bounds,
  );
}

export function panViewportByPx(
  viewport: TimeViewport,
  bounds: TimelineBounds,
  deltaPx: number,
  trackWidthPx: number,
): TimeViewport {
  if (trackWidthPx <= 0 || !Number.isFinite(deltaPx) || deltaPx === 0) {
    return viewport;
  }
  const span = viewport.endMs - viewport.startMs;
  const deltaMs = (deltaPx / trackWidthPx) * span;
  return clampViewport(
    { startMs: viewport.startMs + deltaMs, endMs: viewport.endMs + deltaMs },
    bounds,
  );
}

function pickTickStep(spanMs: number, trackWidthPx: number): TickStepSpec {
  const width = Math.max(160, trackWidthPx);
  for (const spec of TICK_STEPS) {
    const pxPerTick = (spec.stepMs / spanMs) * width;
    if (pxPerTick >= spec.minGapPx) {
      return spec;
    }
  }
  return TICK_STEPS[TICK_STEPS.length - 1]!;
}

function formatTickLabel(
  timeMs: number,
  spec: TickStepSpec,
): { label: string; isDayBoundary: boolean } {
  const d = new Date(timeMs);
  const hh = d.getHours();
  const mm = d.getMinutes();
  const ss = d.getSeconds();
  const isMidnight = hh === 0 && mm === 0 && ss === 0;

  if (spec.kind === "day" || isMidnight) {
    return {
      label: `${d.getMonth() + 1}月${d.getDate()}日`,
      isDayBoundary: true,
    };
  }

  if (spec.kind === "second") {
    return {
      label: `${pad2(hh)}:${pad2(mm)}:${pad2(ss)}`,
      isDayBoundary: false,
    };
  }

  return {
    label: `${pad2(hh)}:${pad2(mm)}`,
    isDayBoundary: false,
  };
}

/**
 * 按本地时区生成自适应、不重叠、不重复的时间刻度；跨天（00:00）自动标注日期（如「12月3日」）。
 */
export function generateTimelineTicks(
  viewport: TimeViewport,
  trackWidthPx: number,
): TimelineTick[] {
  const spanMs = viewport.endMs - viewport.startMs;
  if (!Number.isFinite(spanMs) || spanMs <= 0) return [];

  const spec = pickTickStep(spanMs, trackWidthPx);
  // 稍微超出左右边界以便平移/缩放时刻度文字平滑滑入滑出（axis 容器 overflow: hidden）
  const overdrawMs = spanMs * 0.08;
  const rangeStart = viewport.startMs - overdrawMs;
  const rangeEnd = viewport.endMs + overdrawMs;

  const ticks: TimelineTick[] = [];
  const pushTick = (timeMs: number) => {
    const pct = ((timeMs - viewport.startMs) / spanMs) * 100;
    const { label, isDayBoundary } = formatTickLabel(timeMs, spec);
    ticks.push({ timeMs, pct, label, isDayBoundary });
  };

  if (spec.kind === "day") {
    const startDate = new Date(rangeStart);
    const y = startDate.getFullYear();
    const m = startDate.getMonth();
    let d = startDate.getDate();
    let guard = 0;
    while (guard < 64) {
      guard += 1;
      const t = new Date(y, m, d, 0, 0, 0, 0).getTime();
      if (t > rangeEnd) break;
      if (t >= rangeStart) {
        pushTick(t);
      }
      d += 1;
    }
    return ticks;
  }

  if (spec.kind === "hour") {
    const startDate = new Date(rangeStart);
    const y = startDate.getFullYear();
    const m = startDate.getMonth();
    let d = startDate.getDate();
    let h = Math.floor(startDate.getHours() / spec.unitCount) * spec.unitCount;
    let guard = 0;
    let prevMs = Number.NEGATIVE_INFINITY;
    while (guard < 200) {
      guard += 1;
      const t = new Date(y, m, d, h, 0, 0, 0).getTime();
      if (t > rangeEnd) break;
      if (t >= rangeStart && t > prevMs) {
        pushTick(t);
        prevMs = t;
      }
      h += spec.unitCount;
      if (h >= 24) {
        d += Math.floor(h / 24);
        h = h % 24;
      }
    }
    return ticks;
  }

  // second / minute 级均整除 1 小时，对齐到本地整点
  const startDate = new Date(rangeStart);
  const hourAnchorMs = new Date(
    startDate.getFullYear(),
    startDate.getMonth(),
    startDate.getDate(),
    startDate.getHours(),
    0,
    0,
    0,
  ).getTime();
  const offset = rangeStart - hourAnchorMs;
  const firstIdx = Math.ceil(offset / spec.stepMs);
  let t = hourAnchorMs + firstIdx * spec.stepMs;
  let guard = 0;
  while (t <= rangeEnd && guard < 200) {
    guard += 1;
    if (t >= rangeStart) {
      pushTick(t);
    }
    t += spec.stepMs;
  }
  return ticks;
}

/**
 * 仅对当前视野内（[0%, 100%]）的同泳道密集点做对称拉开，保证最小像素间距不重叠。
 */
export function spreadVisibleDots<T>(
  items: readonly RawPositionedEvent<T>[],
  trackWidthPx: number,
): SpreadPositionedEvent<T>[] {
  const visible = items.filter((it) => it.rawPct >= 0 && it.rawPct <= 100);
  if (visible.length <= 1) {
    return visible.map((it) => ({ ...it, pct: it.rawPct }));
  }

  const sorted = [...visible].sort((a, b) =>
    a.rawPct !== b.rawPct ? a.rawPct - b.rawPct : a.timeMs - b.timeMs,
  );

  const minPct = 0.5;
  const maxPct = 99.5;
  const usableSpan = maxPct - minPct;
  const width = Math.max(160, trackWidthPx);
  const desiredGapPct = (MIN_DOT_GAP_PX / width) * 100;
  const gapPct = Math.min(desiredGapPct, usableSpan / (sorted.length - 1));

  interface Cluster {
    items: RawPositionedEvent<T>[];
    sumRaw: number;
    left: number;
    right: number;
  }

  const makeCluster = (
    clusterItems: RawPositionedEvent<T>[],
    sumRaw: number,
  ): Cluster => {
    const halfSpan = ((clusterItems.length - 1) * gapPct) / 2;
    const rawCenter = sumRaw / clusterItems.length;
    const center = Math.max(
      minPct + halfSpan,
      Math.min(maxPct - halfSpan, rawCenter),
    );
    return {
      items: clusterItems,
      sumRaw,
      left: center - halfSpan,
      right: center + halfSpan,
    };
  };

  const stack: Cluster[] = [];
  for (const it of sorted) {
    let curr = makeCluster([it], it.rawPct);
    while (stack.length > 0) {
      const prev = stack[stack.length - 1]!;
      if (prev.right + gapPct > curr.left + 1e-6) {
        stack.pop();
        curr = makeCluster(
          [...prev.items, ...curr.items],
          prev.sumRaw + curr.sumRaw,
        );
      } else {
        break;
      }
    }
    stack.push(curr);
  }

  const result: SpreadPositionedEvent<T>[] = [];
  for (const cluster of stack) {
    for (let i = 0; i < cluster.items.length; i += 1) {
      const it = cluster.items[i]!;
      result.push({
        item: it.item,
        timeMs: it.timeMs,
        rawPct: it.rawPct,
        pct: cluster.left + i * gapPct,
      });
    }
  }
  return result;
}

export function isSameLocalDay(aMs: number, bMs: number): boolean {
  const a = new Date(aMs);
  const b = new Date(bMs);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function formatEventTime(iso: string, includeDate: boolean): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  if (!includeDate) return time;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${time}`;
}

/**
 * 格式化当前视野跨度（如「约 15 分钟」「约 6 小时」）。
 */
export function formatViewportSpan(spanMs: number): string {
  if (!Number.isFinite(spanMs) || spanMs <= 0) return "";
  const totalSec = Math.max(1, Math.round(spanMs / 1_000));
  if (totalSec < 60) {
    return `约 ${totalSec} 秒`;
  }
  const totalMin = Math.round(spanMs / 60_000);
  if (totalMin < 60) {
    return `约 ${totalMin} 分钟`;
  }
  const hours = spanMs / 3_600_000;
  if (hours < 10) {
    const roundedHalf = Math.round(hours * 2) / 2;
    if (roundedHalf >= 10) {
      return `约 ${Math.round(roundedHalf)} 小时`;
    }
    return Number.isInteger(roundedHalf)
      ? `约 ${roundedHalf} 小时`
      : `约 ${roundedHalf.toFixed(1)} 小时`;
  }
  return `约 ${Math.round(hours)} 小时`;
}

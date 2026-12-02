import * as React from "react";
import { displayNameForId } from "../../chat/members";
import { agentAccentVar, agentInitials, formatTokens } from "./helpers";
import {
  MAX_TIMELINE_SPAN_MS,
  MIN_TIMELINE_SPAN_MS,
  ZOOM_STEP_FACTOR,
  computeFitViewport,
  extractTimelineBounds,
  formatEventTime,
  formatViewportSpan,
  generateTimelineTicks,
  isSameLocalDay,
  panViewportByPx,
  sliderToSpanMs,
  spanMsToSlider,
  spreadVisibleDots,
  zoomViewportAt,
  zoomViewportToSpan,
  type RawPositionedEvent,
  type SpreadPositionedEvent,
  type TimeViewport,
  type TimelineBounds,
} from "./timeline";
import type { AgentProgress, LaneEvent } from "./types";

export interface LaneViewProps {
  events: readonly LaneEvent[];
  agents: readonly AgentProgress[];
  onOpenEvent?: (eventId: string) => void;
  renderAgentIcon?: (agent: AgentProgress, animate: boolean) => React.ReactNode;
  className?: string;
  /** 切换任务时传入新值，自动恢复适应全部 */
  resetKey?: string;
  /** 外部递增此计数以触发「适应全部」 */
  fitRequestKey?: number;
  /** 是否在泳道右上角缩放工具条并排显示「适应全部」按钮（默认 true） */
  showFitButton?: boolean;
  /** 通知父级当前是否处于手动缩放/平移状态 */
  onZoomStateChange?: (isZoomed: boolean) => void;
}

interface LaneRowData {
  agent: AgentProgress;
  events: SpreadPositionedEvent<LaneEvent>[];
  tokensTotal: number;
}

interface DragState {
  pointerId: number;
  startX: number;
  trackWidth: number;
  startViewport: TimeViewport;
  moved: boolean;
}

const KIND_LABELS: Record<NonNullable<LaneEvent["kind"]>, string> = {
  work: "推进",
  message: "沟通",
  handoff: "交接",
  error: "异常",
};

const DEFAULT_TRACK_WIDTH_PX = 520;
const DRAG_THRESHOLD_PX = 3;

function DefaultAgentAvatar({ agent }: { agent: AgentProgress }) {
  const accent = agentAccentVar(agent.kind);
  return (
    <span
      className="constella-ov__lane-avatar"
      style={{ "--lane-accent": accent } as React.CSSProperties}
      aria-hidden="true"
    >
      {agentInitials(displayNameForId(agent.memberId, agent.name))}
    </span>
  );
}

export function LaneView({
  events,
  agents,
  onOpenEvent,
  renderAgentIcon,
  className,
  resetKey,
  fitRequestKey,
  showFitButton = true,
  onZoomStateChange,
}: LaneViewProps) {
  const [activeEventId, setActiveEventId] = React.useState<string | null>(null);
  const [customViewport, setCustomViewport] =
    React.useState<TimeViewport | null>(null);
  const [trackWidthPx, setTrackWidthPx] = React.useState<number>(
    DEFAULT_TRACK_WIDTH_PX,
  );
  const [isDragging, setIsDragging] = React.useState(false);
  const [isSliding, setIsSliding] = React.useState(false);

  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const axisRef = React.useRef<HTMLDivElement | null>(null);
  const bodyRef = React.useRef<HTMLDivElement | null>(null);
  const dragRef = React.useRef<DragState | null>(null);
  const sliderTrackRef = React.useRef<HTMLDivElement | null>(null);
  const sliderPointerIdRef = React.useRef<number | null>(null);

  // 解析所有事件时间戳与边界
  const { parsedEvents, timelineBounds, fitViewport } = React.useMemo(() => {
    const parsed = events.map((ev) => ({
      event: ev,
      timeMs: new Date(ev.at).getTime(),
    }));
    const validTimes = parsed
      .map((p) => p.timeMs)
      .filter((t) => Number.isFinite(t));
    const bounds = extractTimelineBounds(validTimes);
    const fit = bounds ? computeFitViewport(bounds) : null;
    return { parsedEvents: parsed, timelineBounds: bounds, fitViewport: fit };
  }, [events]);

  const effectiveViewport = customViewport ?? fitViewport;
  const isZoomed = customViewport !== null;
  const hasTimeline = timelineBounds !== null && effectiveViewport !== null;
  const currentSpanMs = effectiveViewport
    ? Math.max(0, effectiveViewport.endMs - effectiveViewport.startMs)
    : null;
  const sliderPos = currentSpanMs !== null ? spanMsToSlider(currentSpanMs) : 0;
  const spanLabel =
    currentSpanMs !== null ? formatViewportSpan(currentSpanMs) : "";
  const atMinZoom =
    !hasTimeline ||
    currentSpanMs === null ||
    currentSpanMs >= MAX_TIMELINE_SPAN_MS - 1;
  const atMaxZoom =
    !hasTimeline ||
    currentSpanMs === null ||
    currentSpanMs <= MIN_TIMELINE_SPAN_MS + 1;

  // 同步最新数据到 ref，供原生 wheel/gesture 监听安全读取，无需频繁解绑重绑
  const boundsRef = React.useRef<TimelineBounds | null>(timelineBounds);
  const fitViewportRef = React.useRef<TimeViewport | null>(fitViewport);
  const viewportRef = React.useRef<TimeViewport | null>(effectiveViewport);
  boundsRef.current = timelineBounds;
  fitViewportRef.current = fitViewport;
  viewportRef.current = effectiveViewport;

  // 切换任务时重置缩放
  const prevResetKeyRef = React.useRef(resetKey);
  React.useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      setCustomViewport(null);
      setActiveEventId(null);
    }
  }, [resetKey]);

  // 当时间记录被清空时退出自定义视野
  React.useEffect(() => {
    if (!timelineBounds) {
      setCustomViewport(null);
      sliderPointerIdRef.current = null;
      setIsSliding(false);
    }
  }, [timelineBounds]);

  // 响应父级「适应全部」按钮点击
  const prevFitRequestRef = React.useRef(fitRequestKey);
  React.useEffect(() => {
    if (
      fitRequestKey !== undefined &&
      prevFitRequestRef.current !== fitRequestKey
    ) {
      prevFitRequestRef.current = fitRequestKey;
      setCustomViewport(null);
    }
  }, [fitRequestKey]);

  // 通知父级当前是否处于自定义缩放/平移态
  React.useEffect(() => {
    onZoomStateChange?.(isZoomed);
  }, [isZoomed, onZoomStateChange]);

  const handleFitAll = React.useCallback(() => {
    setCustomViewport(null);
  }, []);

  const applySliderPosition = React.useCallback((ratio: number) => {
    const bounds = boundsRef.current;
    if (!bounds) return;
    const clamped = Math.max(0, Math.min(1, ratio));
    const targetSpan = sliderToSpanMs(clamped);
    setCustomViewport((prev) => {
      const cur = prev ?? fitViewportRef.current;
      if (!cur) return prev;
      return zoomViewportToSpan(cur, bounds, targetSpan, 0.5);
    });
  }, []);

  const handleStepZoom = React.useCallback(
    (direction: "in" | "out", steps = 1) => {
      const bounds = boundsRef.current;
      if (!bounds) return;
      const stepMultiplier = Math.pow(ZOOM_STEP_FACTOR, steps);
      const factor = direction === "in" ? 1 / stepMultiplier : stepMultiplier;
      setActiveEventId(null);
      setCustomViewport((prev) => {
        const cur = prev ?? fitViewportRef.current;
        if (!cur) return prev;
        return zoomViewportAt(cur, bounds, 0.5, factor);
      });
    },
    [],
  );

  const updateSliderFromClientX = React.useCallback(
    (clientX: number) => {
      const trackEl = sliderTrackRef.current;
      if (!trackEl) return;
      const rect = trackEl.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = (clientX - rect.left) / rect.width;
      applySliderPosition(ratio);
    },
    [applySliderPosition],
  );

  const handleSliderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!hasTimeline) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    sliderPointerIdRef.current = e.pointerId;
    setIsSliding(true);
    setActiveEventId(null);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 忽略不支持指针捕获的环境
    }
    updateSliderFromClientX(e.clientX);
  };

  const handleSliderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (sliderPointerIdRef.current !== e.pointerId) return;
    updateSliderFromClientX(e.clientX);
  };

  const finishSliderDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (sliderPointerIdRef.current !== e.pointerId) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // 忽略释放失败
    }
    sliderPointerIdRef.current = null;
    setIsSliding(false);
  };

  const handleSliderKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!hasTimeline) return;
    switch (e.key) {
      case "ArrowRight":
      case "ArrowUp":
        e.preventDefault();
        handleStepZoom("in", 1);
        break;
      case "ArrowLeft":
      case "ArrowDown":
        e.preventDefault();
        handleStepZoom("out", 1);
        break;
      case "PageUp":
        e.preventDefault();
        handleStepZoom("in", 2);
        break;
      case "PageDown":
        e.preventDefault();
        handleStepZoom("out", 2);
        break;
      case "Home":
        e.preventDefault();
        setActiveEventId(null);
        applySliderPosition(0);
        break;
      case "End":
        e.preventDefault();
        setActiveEventId(null);
        applySliderPosition(1);
        break;
      default:
        break;
    }
  };

  const getTimeRegionHit = React.useCallback(
    (clientX: number, clientY: number): { ratio: number; width: number } | null => {
      const axisEl = axisRef.current;
      const bodyEl = bodyRef.current;
      if (!axisEl || !bodyEl) return null;
      const axisRect = axisEl.getBoundingClientRect();
      const bodyRect = bodyEl.getBoundingClientRect();
      if (axisRect.width <= 0) return null;
      const inX = clientX >= axisRect.left && clientX <= axisRect.right;
      const inY = clientY >= axisRect.top && clientY <= bodyRect.bottom;
      if (!inX || !inY) return null;
      const ratio = Math.max(
        0,
        Math.min(1, (clientX - axisRect.left) / axisRect.width),
      );
      return { ratio, width: axisRect.width };
    },
    [],
  );

  // 汇总泳道行、刻度与可见点位置
  const { rows, ticks, gridTicks, totalTokens, showDateInTooltip } =
    React.useMemo(() => {
      const agentList: AgentProgress[] = [...agents];
      const knownIds = new Set(agentList.map((a) => a.memberId));
      for (const { event } of parsedEvents) {
        if (!knownIds.has(event.actor)) {
          knownIds.add(event.actor);
          agentList.push({
            memberId: event.actor,
            name: displayNameForId(event.actor),
            kind: "other",
            status: "idle",
          });
        }
      }

      const startMs = effectiveViewport?.startMs ?? 0;
      const spanMs = effectiveViewport
        ? effectiveViewport.endMs - effectiveViewport.startMs
        : 0;

      const allByActor = new Map<string, RawPositionedEvent<LaneEvent>[]>();
      for (const { event, timeMs } of parsedEvents) {
        const rawPct =
          Number.isFinite(timeMs) && spanMs > 0
            ? ((timeMs - startMs) / spanMs) * 100
            : 50;
        const list = allByActor.get(event.actor) ?? [];
        list.push({
          item: event,
          timeMs: Number.isFinite(timeMs) ? timeMs : 0,
          rawPct,
        });
        allByActor.set(event.actor, list);
      }

      let grandTotal = 0;
      const laneRows: LaneRowData[] = agentList.map((agent) => {
        const raw = allByActor.get(agent.memberId) ?? [];
        const positioned = spreadVisibleDots(raw, trackWidthPx);
        const eventTokenSum = raw.reduce(
          (acc, it) =>
            acc + (typeof it.item.tokens === "number" ? it.item.tokens : 0),
          0,
        );
        const tokensTotal =
          agent.tokensUsed !== undefined ? agent.tokensUsed : eventTokenSum;
        grandTotal += tokensTotal;
        return { agent, events: positioned, tokensTotal };
      });

      const allTicks = effectiveViewport
        ? generateTimelineTicks(effectiveViewport, trackWidthPx)
        : [];
      const visibleGridTicks = allTicks.filter(
        (t) => t.pct >= 0 && t.pct <= 100,
      );

      const multiDay =
        (timelineBounds !== null &&
          !isSameLocalDay(timelineBounds.minMs, timelineBounds.maxMs)) ||
        (effectiveViewport !== null &&
          !isSameLocalDay(effectiveViewport.startMs, effectiveViewport.endMs));

      return {
        rows: laneRows,
        ticks: allTicks,
        gridTicks: visibleGridTicks,
        totalTokens: grandTotal,
        showDateInTooltip: multiDay,
      };
    }, [agents, parsedEvents, effectiveViewport, timelineBounds, trackWidthPx]);

  const hasRows = rows.length > 0;

  // 监测时间轴实际像素宽度，确保刻度与点距自适应不重叠
  React.useEffect(() => {
    if (!hasRows) return;
    const axisEl = axisRef.current;
    if (!axisEl) return;

    const updateWidth = () => {
      const next = Math.round(axisEl.getBoundingClientRect().width);
      if (next > 0) {
        setTrackWidthPx((prev) => (prev === next ? prev : next));
      }
    };
    updateWidth();

    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(axisEl);
    return () => observer.disconnect();
  }, [hasRows]);

  // 原生非 passive 滚轮与 macOS 捏合手势监听：仅在时间区域内阻止页面缩放与滚动
  React.useEffect(() => {
    if (!hasRows) return;
    const rootEl = rootRef.current;
    if (!rootEl) return;

    const onWheel = (e: WheelEvent) => {
      const bounds = boundsRef.current;
      if (!bounds) return;

      const hit = getTimeRegionHit(e.clientX, e.clientY);
      if (!hit) return;

      e.preventDefault();

      const modeScale =
        e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      const dx = e.deltaX * modeScale;
      const dy = e.deltaY * modeScale;

      if (e.ctrlKey || e.metaKey) {
        // 触控板双指捏合（wheel 带 ctrlKey）或 Ctrl/Cmd + 滚轮
        if (dy === 0) return;
        const clampedDy = Math.max(-120, Math.min(120, dy));
        const factor = Math.exp(clampedDy * 0.0085);
        setCustomViewport((prev) => {
          const cur = prev ?? fitViewportRef.current;
          if (!cur) return prev;
          return zoomViewportAt(cur, bounds, hit.ratio, factor);
        });
        return;
      }

      if (e.shiftKey) {
        // Shift + 滚轮：横向平移
        const panPx = Math.abs(dx) >= Math.abs(dy) ? dx : dy;
        if (panPx === 0) return;
        setCustomViewport((prev) => {
          const cur = prev ?? fitViewportRef.current;
          if (!cur) return prev;
          return panViewportByPx(cur, bounds, panPx, hit.width);
        });
        return;
      }

      // 横向滚动（触控板左右滑 / 倾斜滚轮）：横向平移
      if (Math.abs(dx) > Math.abs(dy)) {
        setCustomViewport((prev) => {
          const cur = prev ?? fitViewportRef.current;
          if (!cur) return prev;
          return panViewportByPx(cur, bounds, dx, hit.width);
        });
        return;
      }

      // 普通纵向滚轮：以鼠标所指时刻为中心缩放
      if (dy !== 0) {
        const clampedDy = Math.max(-240, Math.min(240, dy));
        const factor = Math.exp(clampedDy * 0.0022);
        setCustomViewport((prev) => {
          const cur = prev ?? fitViewportRef.current;
          if (!cur) return prev;
          return zoomViewportAt(cur, bounds, hit.ratio, factor);
        });
      }
    };

    // macOS WebKit 触控板双指捏合会同时派发 gesturestart/gesturechange，需在时间区域内阻止页面缩放
    const onGesture = (e: Event) => {
      if (!boundsRef.current) return;
      const gesture = e as Event & { clientX?: number; clientY?: number };
      if (
        typeof gesture.clientX === "number" &&
        typeof gesture.clientY === "number"
      ) {
        if (!getTimeRegionHit(gesture.clientX, gesture.clientY)) return;
        e.preventDefault();
        return;
      }
      const target = e.target;
      if (
        target instanceof Element &&
        target.closest('[data-time-region="true"]')
      ) {
        e.preventDefault();
      }
    };

    rootEl.addEventListener("wheel", onWheel, { passive: false });
    rootEl.addEventListener("gesturestart", onGesture, { passive: false });
    rootEl.addEventListener("gesturechange", onGesture, { passive: false });
    return () => {
      rootEl.removeEventListener("wheel", onWheel);
      rootEl.removeEventListener("gesturestart", onGesture);
      rootEl.removeEventListener("gesturechange", onGesture);
    };
  }, [hasRows, getTimeRegionHit]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (!boundsRef.current) return;
    if (
      e.target instanceof Element &&
      e.target.closest(
        ".constella-ov__lane-dot-btn, .constella-ov__lane-toolbar",
      )
    ) {
      return;
    }
    const hit = getTimeRegionHit(e.clientX, e.clientY);
    const startViewport = viewportRef.current;
    if (!hit || !startViewport) return;

    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      trackWidth: hit.width,
      startViewport,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const deltaX = e.clientX - drag.startX;

    if (!drag.moved) {
      if (Math.abs(deltaX) < DRAG_THRESHOLD_PX) return;
      drag.moved = true;
      setIsDragging(true);
      setActiveEventId(null);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // 忽略不支持指针捕获的环境
      }
    }

    const bounds = boundsRef.current;
    if (!bounds) return;
    setCustomViewport(
      panViewportByPx(drag.startViewport, bounds, -deltaX, drag.trackWidth),
    );
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (drag.moved) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // 忽略释放失败
      }
      setIsDragging(false);
    }
    dragRef.current = null;
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!boundsRef.current) return;
    if (
      e.target instanceof Element &&
      e.target.closest(
        ".constella-ov__lane-dot-btn, .constella-ov__lane-toolbar",
      )
    ) {
      return;
    }
    if (!getTimeRegionHit(e.clientX, e.clientY)) return;
    handleFitAll();
  };

  if (!hasRows) {
    return (
      <div
        className={["constella-ov__empty", className ?? ""]
          .filter(Boolean)
          .join(" ")}
      >
        <div className="constella-ov__empty-title">暂无成员泳道</div>
        <div className="constella-ov__empty-sub">
          有成员参与任务后，这里会按时间轴记录每一步动作与 token 消耗
        </div>
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      className={["constella-ov__lane-root", className ?? ""]
        .filter(Boolean)
        .join(" ")}
      data-slot="lane-view"
      data-dragging={isDragging ? "true" : "false"}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onLostPointerCapture={finishDrag}
      onDoubleClick={handleDoubleClick}
    >
      {/* 泳道右上角缩放工具条：视野跨度 + 对数缩放滑杆 + 适应全部 */}
      <div
        className="constella-ov__lane-toolbar"
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        {spanLabel ? (
          <span
            className="constella-ov__zoom-span"
            title={`当前时间轴视野跨度${spanLabel}`}
          >
            {spanLabel}
          </span>
        ) : null}

        <div
          className="constella-ov__zoom-control"
          role="group"
          aria-label="时间轴缩放控制"
        >
          <button
            type="button"
            className="constella-ov__zoom-btn"
            disabled={atMinZoom}
            aria-label="缩小时间轴（扩大视野）"
            title="缩小（视野扩大，最宽 48 小时）"
            onClick={() => handleStepZoom("out", 1)}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M3.5 8H12.5"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
            </svg>
          </button>

          <div
            className="constella-ov__zoom-slider"
            role="slider"
            tabIndex={hasTimeline ? 0 : -1}
            aria-label="时间轴缩放"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(sliderPos * 100)}
            aria-valuetext={
              spanLabel ? `当前视野${spanLabel}` : "暂无时间记录"
            }
            aria-disabled={!hasTimeline ? "true" : undefined}
            data-disabled={!hasTimeline ? "true" : "false"}
            data-sliding={isSliding ? "true" : "false"}
            title="拖动调节时间轴视野（最左 48 小时，最右 5 秒）"
            onPointerDown={handleSliderPointerDown}
            onPointerMove={handleSliderPointerMove}
            onPointerUp={finishSliderDrag}
            onPointerCancel={finishSliderDrag}
            onLostPointerCapture={finishSliderDrag}
            onKeyDown={handleSliderKeyDown}
          >
            <div ref={sliderTrackRef} className="constella-ov__zoom-track">
              <span
                className="constella-ov__zoom-fill"
                style={{ width: `${sliderPos * 100}%` }}
                aria-hidden="true"
              />
              <span
                className="constella-ov__zoom-thumb-hit"
                style={{ left: `${sliderPos * 100}%` }}
                aria-hidden="true"
              >
                <span className="constella-ov__zoom-thumb" />
              </span>
            </div>
          </div>

          <button
            type="button"
            className="constella-ov__zoom-btn"
            disabled={atMaxZoom}
            aria-label="放大时间轴（缩小视野）"
            title="放大（视野缩小，最细 5 秒）"
            onClick={() => handleStepZoom("in", 1)}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M3.5 8H12.5M8 3.5V12.5"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        {showFitButton ? (
          <button
            type="button"
            className="constella-ov__fit-btn"
            data-zoomed={isZoomed ? "true" : "false"}
            disabled={!hasTimeline}
            title="适应全部记录（也可双击时间区域空白处）"
            onClick={handleFitAll}
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M2.5 5.5V3.5C2.5 2.95 2.95 2.5 3.5 2.5H5.5M10.5 2.5H12.5C13.05 2.5 13.5 2.95 13.5 3.5V5.5M13.5 10.5V12.5C13.5 13.05 13.05 13.5 12.5 13.5H10.5M5.5 13.5H3.5C2.95 13.5 2.5 13.05 2.5 12.5V10.5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>适应全部</span>
          </button>
        ) : null}
      </div>

      {/* 顶部时间刻度 */}
      <div className="constella-ov__lane-axis-row" aria-hidden="true">
        <div className="constella-ov__lane-col-head">成员</div>
        <div
          ref={axisRef}
          className="constella-ov__lane-axis"
          data-time-region="true"
          data-interactive={hasTimeline ? "true" : "false"}
        >
          {ticks.map((tick) => (
            <span
              key={tick.timeMs}
              className="constella-ov__lane-tick"
              data-day-boundary={tick.isDayBoundary ? "true" : "false"}
              style={{ left: `${tick.pct}%` }}
            >
              {tick.label}
            </span>
          ))}
        </div>
        <div className="constella-ov__lane-col-head constella-ov__lane-col-head--right">
          本任务 Token
        </div>
      </div>

      {/* 各 Agent 泳道 */}
      <div ref={bodyRef} className="constella-ov__lane-body">
        {rows.map((row, rowIndex) => {
          const agentName = displayNameForId(
            row.agent.memberId,
            row.agent.name,
          );
          const accent = agentAccentVar(row.agent.kind);
          const isFirstRow = rowIndex === 0;
          const rowHasActive =
            !isDragging &&
            activeEventId !== null &&
            row.events.some((it) => it.item.id === activeEventId);

          return (
            <div
              key={row.agent.memberId}
              className="constella-ov__lane-row"
              data-has-active={rowHasActive ? "true" : "false"}
              style={{ "--lane-accent": accent } as React.CSSProperties}
            >
              <div className="constella-ov__lane-agent">
                <span className="constella-ov__lane-icon-slot">
                  {renderAgentIcon ? (
                    renderAgentIcon(row.agent, rowIndex < 6)
                  ) : (
                    <DefaultAgentAvatar agent={row.agent} />
                  )}
                </span>
                <span className="constella-ov__lane-agent-meta">
                  <span className="constella-ov__lane-agent-name">
                    {agentName}
                  </span>
                  {row.agent.isSupervisor ? (
                    <span className="constella-ov__lane-role">主管</span>
                  ) : null}
                </span>
              </div>

              <div
                className="constella-ov__lane-track"
                data-time-region="true"
                data-interactive={hasTimeline ? "true" : "false"}
              >
                {/* 纵向参考刻度线 */}
                {gridTicks.map((tick) => (
                  <span
                    key={tick.timeMs}
                    className="constella-ov__lane-gridline"
                    data-day-boundary={tick.isDayBoundary ? "true" : "false"}
                    style={{ left: `${tick.pct}%` }}
                    aria-hidden="true"
                  />
                ))}
                <span className="constella-ov__lane-rail" aria-hidden="true" />

                {row.events.map(({ item: event, pct }) => {
                  const kind = event.kind ?? "work";
                  const isActive = !isDragging && activeEventId === event.id;
                  const align =
                    pct < 22 ? "left" : pct > 78 ? "right" : "center";
                  const placement = isFirstRow ? "bottom" : "top";
                  const hasTokens =
                    typeof event.tokens === "number" && event.tokens > 0;
                  const eventTimeText = formatEventTime(
                    event.at,
                    showDateInTooltip,
                  );

                  return (
                    <div
                      key={event.id}
                      className="constella-ov__lane-point"
                      style={{ left: `${pct}%` }}
                      data-active={isActive ? "true" : "false"}
                    >
                      <button
                        type="button"
                        className="constella-ov__lane-dot-btn"
                        data-kind={kind}
                        aria-label={`${agentName} ${eventTimeText}：${event.oneLine}${
                          hasTokens
                            ? `（${formatTokens(event.tokens)} tokens）`
                            : ""
                        }`}
                        onMouseEnter={() => {
                          if (!isDragging) setActiveEventId(event.id);
                        }}
                        onMouseLeave={() =>
                          setActiveEventId((cur) =>
                            cur === event.id ? null : cur,
                          )
                        }
                        onFocus={() => setActiveEventId(event.id)}
                        onBlur={() =>
                          setActiveEventId((cur) =>
                            cur === event.id ? null : cur,
                          )
                        }
                        onClick={() => onOpenEvent?.(event.id)}
                      >
                        <span
                          className="constella-ov__lane-dot"
                          data-kind={kind}
                        />
                      </button>

                      <div
                        className="constella-ov__lane-tip"
                        role="tooltip"
                        data-align={align}
                        data-placement={placement}
                        data-visible={isActive ? "true" : "false"}
                      >
                        <div className="constella-ov__lane-tip-line">
                          {event.oneLine}
                        </div>
                        <div className="constella-ov__lane-tip-meta">
                          <span>{eventTimeText}</span>
                          <span
                            className="constella-ov__lane-tip-kind"
                            data-kind={kind}
                          >
                            {KIND_LABELS[kind]}
                          </span>
                          {hasTokens ? (
                            <span className="constella-ov__lane-tip-tokens">
                              {formatTokens(event.tokens)} tokens
                              {event.costUsd !== undefined &&
                                ` · US$${event.costUsd.toFixed(4)}`}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div
                className="constella-ov__lane-tokens"
                title={
                  row.tokensTotal > 0
                    ? `${agentName} 本任务累计 ${row.tokensTotal.toLocaleString("en-US")} tokens`
                    : `${agentName} 暂无 token 记录`
                }
              >
                <span className="constella-ov__lane-tokens-val">
                  {formatTokens(row.tokensTotal)}
                </span>
                {row.tokensTotal > 0 ? (
                  <span className="constella-ov__lane-tokens-unit">tok</span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {/* 底部图例 + 汇总 */}
      <div className="constella-ov__lane-footer">
        <div className="constella-ov__lane-legend" aria-label="事件类型说明">
          <span className="constella-ov__legend-item">
            <span className="constella-ov__legend-dot" data-kind="work" />
            推进
          </span>
          <span className="constella-ov__legend-item">
            <span className="constella-ov__legend-dot" data-kind="message" />
            沟通
          </span>
          <span className="constella-ov__legend-item">
            <span className="constella-ov__legend-dot" data-kind="handoff" />
            交接
          </span>
          <span className="constella-ov__legend-item">
            <span className="constella-ov__legend-dot" data-kind="error" />
            异常
          </span>
        </div>
        <div className="constella-ov__lane-total">
          <span>共 {events.length} 条记录</span>
          <span className="constella-ov__lane-total-sep" aria-hidden="true">
            ·
          </span>
          <span>合计 {formatTokens(totalTokens)} tokens</span>
        </div>
      </div>
    </div>
  );
}

// Pure 4-layer interaction state machine for Constella's side-notch HUD:
//   strip (icons only) -> expanded (icons + numbers) -> hover-row (capsule) -> detail (panel)
// Zero DOM / React imports so Node tests run it directly.
import {
  SIDE_NOTCH_ENTER_MS,
  SIDE_NOTCH_LEAVE_MS,
} from "./rest-fold-machine.ts";

export {
  SIDE_NOTCH_ENTER_MS,
  SIDE_NOTCH_LEAVE_MS,
  initialRestFoldState,
  reduceRestFold,
  type RestFoldEvent,
  type RestFoldState,
  type RestFoldTiming,
} from "./rest-fold-machine.ts";

/** The 4 visual & interaction layers of the HUD. */
export type HUDLayer = "strip" | "expanded" | "hover-row" | "detail";

export interface HUDLayerSnapshot {
  /** Simple HUD with side-notch (autoHide + restStyle === "logos") enabled. */
  sideNotchEnabled: boolean;
  /** Whether the strip is currently folded down to icons only. */
  folded: boolean;
  /** Whether a hover capsule or detail panel surface is open. */
  surfaceOpen: boolean;
  /** Whether the user clicked a row to pin its detail panel. */
  pinned: boolean;
  /** Currently hovered or focused vendor key. */
  hoveredVendor: string | null;
  /** Whether an unread-message envelope panel is open. */
  envelopeOpen?: boolean;
  /** Whether the HUD is actively being dragged. */
  dragging?: boolean;
}

/** Derive the active HUD layer from live scene flags. */
export function resolveHUDLayer(snapshot: HUDLayerSnapshot): HUDLayer {
  if (snapshot.dragging) return "expanded";
  if (snapshot.surfaceOpen && (snapshot.pinned || snapshot.envelopeOpen)) {
    return "detail";
  }
  if (snapshot.surfaceOpen && snapshot.hoveredVendor !== null) {
    return "hover-row";
  }
  if (snapshot.sideNotchEnabled && snapshot.folded) {
    return "strip";
  }
  return "expanded";
}

export interface SideNotchState {
  enabled: boolean;
  layer: HUDLayer;
  pointerInside: boolean;
  hoveredVendor: string | null;
  detailVendor: string | null;
  envelopeVendor: string | null;
  pending: "expand" | "hover-row" | "collapse-row" | "collapse-strip" | null;
  deadline: number | null;
}

export type SideNotchEvent =
  | { type: "pointer-enter"; vendor?: string | null; now: number }
  | { type: "pointer-move-row"; vendor: string | null; now: number }
  | { type: "pointer-leave"; now: number }
  | { type: "click-row"; vendor: string; now: number }
  | { type: "click-envelope"; vendor: string; now: number }
  | { type: "hover-envelope"; vendor: string; now: number }
  | { type: "close-detail"; now: number }
  | { type: "set-enabled"; enabled: boolean; now: number }
  | { type: "timer"; now: number };

export interface SideNotchTiming {
  enterDelayMs: number;
  rowHoverDelayMs: number;
  rowCollapseDelayMs: number;
  leaveDelayMs: number;
}

export const DEFAULT_SIDE_NOTCH_TIMING: SideNotchTiming = {
  enterDelayMs: SIDE_NOTCH_ENTER_MS,
  rowHoverDelayMs: 400,
  rowCollapseDelayMs: 200,
  leaveDelayMs: SIDE_NOTCH_LEAVE_MS,
};

export function initialSideNotchState(enabled = true): SideNotchState {
  return {
    enabled,
    layer: enabled ? "strip" : "expanded",
    pointerInside: false,
    hoveredVendor: null,
    detailVendor: null,
    envelopeVendor: null,
    pending: null,
    deadline: null,
  };
}

const clearPending = (state: SideNotchState): SideNotchState => ({
  ...state,
  pending: null,
  deadline: null,
});

const schedule = (
  state: SideNotchState,
  pending: NonNullable<SideNotchState["pending"]>,
  delayMs: number,
  now: number,
): SideNotchState => ({
  ...state,
  pending,
  deadline: now + Math.max(0, delayMs),
});

function scheduleRowHover(
  state: SideNotchState,
  delayMs: number,
  now: number,
): SideNotchState {
  if (!state.hoveredVendor) return clearPending(state);
  return delayMs <= 0
    ? clearPending({ ...state, layer: "hover-row" })
    : schedule(state, "hover-row", delayMs, now);
}

function scheduleStripCollapse(
  state: SideNotchState,
  timing: SideNotchTiming,
  now: number,
): SideNotchState {
  const base: SideNotchState = {
    ...state,
    detailVendor: null,
    envelopeVendor: null,
  };
  if (!state.enabled) {
    return clearPending({ ...base, layer: "expanded", hoveredVendor: null });
  }
  if (timing.leaveDelayMs <= 0) {
    return clearPending({ ...base, layer: "strip", hoveredVendor: null });
  }
  return schedule(
    { ...base, layer: "expanded" },
    "collapse-strip",
    timing.leaveDelayMs,
    now,
  );
}

function settleClosedDetail(
  state: SideNotchState,
  timing: SideNotchTiming,
  now: number,
): SideNotchState {
  const expanded = clearPending({
    ...state,
    layer: "expanded",
    detailVendor: null,
    envelopeVendor: null,
  });
  return state.pointerInside
    ? expanded
    : scheduleStripCollapse(expanded, timing, now);
}

/** Pure transition function for the 4-layer side-notch HUD. */
export function reduceSideNotch(
  state: SideNotchState,
  event: SideNotchEvent,
  timing: SideNotchTiming = DEFAULT_SIDE_NOTCH_TIMING,
): SideNotchState {
  switch (event.type) {
    case "set-enabled": {
      if (event.enabled === state.enabled) return state;
      if (!event.enabled) {
        const dropStrip =
          state.pending === "expand" || state.pending === "collapse-strip";
        return {
          ...state,
          enabled: false,
          layer: state.layer === "strip" ? "expanded" : state.layer,
          pending: dropStrip ? null : state.pending,
          deadline: dropStrip ? null : state.deadline,
        };
      }
      if (!state.pointerInside && state.layer === "expanded") {
        return clearPending({
          ...state,
          enabled: true,
          layer: "strip",
          hoveredVendor: null,
        });
      }
      return { ...state, enabled: true };
    }

    case "hover-envelope":
      // Hovering a white envelope NEVER opens it or unfolds the strip.
      return state;

    case "pointer-enter": {
      const base: SideNotchState = {
        ...state,
        pointerInside: true,
        hoveredVendor: event.vendor ?? state.hoveredVendor,
      };
      if (state.layer === "detail" || state.layer === "hover-row") {
        return clearPending(base);
      }
      if (state.layer === "expanded") {
        return scheduleRowHover(base, timing.rowHoverDelayMs, event.now);
      }
      // Currently at "strip": debounce enter slightly to filter edge brushes.
      if (timing.enterDelayMs <= 0) {
        return scheduleRowHover(
          clearPending({ ...base, layer: "expanded" }),
          timing.rowHoverDelayMs,
          event.now,
        );
      }
      return schedule(base, "expand", timing.enterDelayMs, event.now);
    }

    case "pointer-move-row": {
      if (!state.pointerInside) return state;
      const base: SideNotchState = { ...state, hoveredVendor: event.vendor };
      if (state.layer === "detail" || state.layer === "strip") return base;
      if (state.layer === "hover-row") {
        return event.vendor === null
          ? clearPending({ ...base, layer: "expanded" })
          : clearPending(base);
      }
      return scheduleRowHover(base, timing.rowHoverDelayMs, event.now);
    }

    case "pointer-leave": {
      const base: SideNotchState = { ...state, pointerInside: false };
      if (state.layer === "strip") {
        return clearPending({ ...base, hoveredVendor: null });
      }
      if (state.layer === "detail" || state.layer === "hover-row") {
        return timing.rowCollapseDelayMs <= 0
          ? settleClosedDetail(base, timing, event.now)
          : schedule(
              base,
              "collapse-row",
              timing.rowCollapseDelayMs,
              event.now,
            );
      }
      return scheduleStripCollapse(base, timing, event.now);
    }

    case "click-row": {
      if (
        state.layer === "detail" &&
        state.detailVendor === event.vendor &&
        state.envelopeVendor === null
      ) {
        return clearPending({
          ...state,
          layer: "expanded",
          detailVendor: null,
          envelopeVendor: null,
        });
      }
      return clearPending({
        ...state,
        layer: "detail",
        hoveredVendor: event.vendor,
        detailVendor: event.vendor,
        envelopeVendor: null,
      });
    }

    case "click-envelope": {
      if (state.layer === "detail" && state.envelopeVendor === event.vendor) {
        return settleClosedDetail(state, timing, event.now);
      }
      return clearPending({
        ...state,
        layer: "detail",
        hoveredVendor: event.vendor,
        detailVendor: event.vendor,
        envelopeVendor: event.vendor,
      });
    }

    case "close-detail":
      return state.layer === "detail"
        ? settleClosedDetail(state, timing, event.now)
        : state;

    case "timer": {
      if (state.pending === null || state.deadline === null) return state;
      if (event.now < state.deadline) return state;
      if (state.pending === "expand") {
        const expanded = clearPending({ ...state, layer: "expanded" });
        if (!state.pointerInside || !state.hoveredVendor) return expanded;
        const remaining = Math.max(
          0,
          timing.rowHoverDelayMs - timing.enterDelayMs,
        );
        return scheduleRowHover(expanded, remaining, event.now);
      }
      if (state.pending === "hover-row") {
        return state.pointerInside && state.hoveredVendor
          ? clearPending({ ...state, layer: "hover-row" })
          : clearPending(state);
      }
      if (state.pending === "collapse-row") {
        return settleClosedDetail(state, timing, event.now);
      }
      if (state.pending === "collapse-strip") {
        return state.pointerInside || !state.enabled
          ? clearPending(state)
          : clearPending({
              ...state,
              layer: "strip",
              hoveredVendor: null,
              detailVendor: null,
              envelopeVendor: null,
            });
      }
      return state;
    }
  }
}

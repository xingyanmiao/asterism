// Debounced fold/unfold reducer for `useRest` so screen-edge jitter never
// causes the side-notch strip to chatter. Zero DOM / React imports.

/** Short enter delay filters accidental brush-past along the screen edge. */
export const SIDE_NOTCH_ENTER_MS = 60;
/** Leave delay prevents rapid fold/unfold chatter near the strip boundary. */
export const SIDE_NOTCH_LEAVE_MS = 250;

export interface RestFoldState {
  folded: boolean;
  pending: "fold" | "unfold" | null;
  deadline: number | null;
}

export type RestFoldEvent =
  | { type: "sync"; resting: boolean; urgent: boolean; now: number }
  | { type: "timer"; now: number };

export interface RestFoldTiming {
  enterDelayMs: number;
  leaveDelayMs: number;
}

export function initialRestFoldState(resting: boolean): RestFoldState {
  return { folded: resting, pending: null, deadline: null };
}

/** Pure fold/unfold transition with separate enter and leave debounce delays. */
export function reduceRestFold(
  state: RestFoldState,
  event: RestFoldEvent,
  timing: RestFoldTiming,
): RestFoldState {
  const enterMs = Math.max(0, timing.enterDelayMs);
  const leaveMs = Math.max(0, timing.leaveDelayMs);

  if (event.type === "timer") {
    if (state.pending === null || state.deadline === null) return state;
    if (event.now < state.deadline) return state;
    return {
      folded: state.pending === "fold",
      pending: null,
      deadline: null,
    };
  }

  // Urgent reasons (click detail, alert, drag, typing, open surface) unfold immediately.
  if (event.urgent) {
    if (!state.folded && state.pending === null) return state;
    return { folded: false, pending: null, deadline: null };
  }

  if (event.resting) {
    if (state.folded) {
      // Cancel any pending unfold (pointer brushed past and left before enterDelay).
      return state.pending === null
        ? state
        : { folded: true, pending: null, deadline: null };
    }
    if (state.pending === "fold") return state;
    if (leaveMs === 0) return { folded: true, pending: null, deadline: null };
    return { folded: false, pending: "fold", deadline: event.now + leaveMs };
  }

  // Pointer entered (non-urgent unfold).
  if (!state.folded) {
    // Pointer came back before leaveDelay expired: stay expanded without flicker.
    return state.pending === null
      ? state
      : { folded: false, pending: null, deadline: null };
  }
  if (state.pending === "unfold") return state;
  if (enterMs === 0) return { folded: false, pending: null, deadline: null };
  return { folded: true, pending: "unfold", deadline: event.now + enterMs };
}

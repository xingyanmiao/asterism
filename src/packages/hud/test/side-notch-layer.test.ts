import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_SIDE_NOTCH_TIMING,
  SIDE_NOTCH_ENTER_MS,
  SIDE_NOTCH_LEAVE_MS,
  initialRestFoldState,
  initialSideNotchState,
  reduceRestFold,
  reduceSideNotch,
  resolveHUDLayer,
} from "../src/scene/hud-layer-machine.ts";
import {
  REST_MS,
  logoStrip,
  restLogoCenters,
  restShape,
  restZone,
} from "../src/scene/rest.ts";
import {
  compactMark,
  innerCorners,
  restingDockStyle,
} from "../src/scene/rest-style.ts";
import { defaultHUDConfig } from "../src/model.ts";
import { layoutConstellaEnvelopes } from "../src/constella-envelope.ts";

test("resolveHUDLayer maps live scene flags to strip, expanded, hover-row, and detail", () => {
  const base = {
    sideNotchEnabled: true,
    folded: false,
    surfaceOpen: false,
    pinned: false,
    hoveredVendor: null as string | null,
  };
  assert.equal(resolveHUDLayer({ ...base, folded: true }), "strip");
  assert.equal(
    resolveHUDLayer({ ...base, sideNotchEnabled: false, folded: true }),
    "expanded",
  );
  assert.equal(
    resolveHUDLayer({ ...base, hoveredVendor: "claude" }),
    "expanded",
  );
  assert.equal(
    resolveHUDLayer({ ...base, surfaceOpen: true, hoveredVendor: "claude" }),
    "hover-row",
  );
  assert.equal(
    resolveHUDLayer({
      ...base,
      surfaceOpen: true,
      pinned: true,
      hoveredVendor: "claude",
    }),
    "detail",
  );
  assert.equal(
    resolveHUDLayer({
      ...base,
      surfaceOpen: true,
      envelopeOpen: true,
      hoveredVendor: "claude",
    }),
    "detail",
  );
  assert.equal(
    resolveHUDLayer({
      ...base,
      folded: true,
      surfaceOpen: true,
      pinned: true,
      hoveredVendor: "claude",
      dragging: true,
    }),
    "expanded",
  );
});

test("4-layer state machine transitions strip -> expanded -> hover-row -> detail -> strip", () => {
  const timing = DEFAULT_SIDE_NOTCH_TIMING;
  let state = initialSideNotchState(true);
  assert.equal(state.layer, "strip");

  // Enter narrow strip on Claude: waits enterDelay (60ms) before expanding.
  state = reduceSideNotch(
    state,
    { type: "pointer-enter", vendor: "claude", now: 0 },
    timing,
  );
  assert.equal(state.layer, "strip");
  assert.equal(state.pending, "expand");

  state = reduceSideNotch(
    state,
    { type: "timer", now: SIDE_NOTCH_ENTER_MS },
    timing,
  );
  assert.equal(state.layer, "expanded");
  assert.equal(state.pending, "hover-row");

  // Continuing to hover Claude opens hover-row capsule at rowHoverDelay (400ms).
  state = reduceSideNotch(state, { type: "timer", now: 400 }, timing);
  assert.equal(state.layer, "hover-row");
  assert.equal(state.hoveredVendor, "claude");

  // Moving to Codex updates the capsule target immediately.
  state = reduceSideNotch(
    state,
    { type: "pointer-move-row", vendor: "openai", now: 450 },
    timing,
  );
  assert.equal(state.layer, "hover-row");
  assert.equal(state.hoveredVendor, "openai");

  // Clicking Codex pins detail; clicking again returns to expanded.
  state = reduceSideNotch(
    state,
    { type: "click-row", vendor: "openai", now: 500 },
    timing,
  );
  assert.equal(state.layer, "detail");
  assert.equal(state.detailVendor, "openai");
  state = reduceSideNotch(
    state,
    { type: "click-row", vendor: "openai", now: 550 },
    timing,
  );
  assert.equal(state.layer, "expanded");
  assert.equal(state.detailVendor, null);

  // Leaving waits leaveDelay (250ms) before folding back to strip.
  state = reduceSideNotch(state, { type: "pointer-leave", now: 600 }, timing);
  assert.equal(state.layer, "expanded");
  assert.equal(state.pending, "collapse-strip");
  state = reduceSideNotch(state, { type: "timer", now: 849 }, timing);
  assert.equal(state.layer, "expanded");
  state = reduceSideNotch(
    state,
    { type: "timer", now: 600 + SIDE_NOTCH_LEAVE_MS },
    timing,
  );
  assert.equal(state.layer, "strip");
  assert.equal(state.hoveredVendor, null);
});

test("enter/leave debounce prevents edge brush flicker and boundary chatter", () => {
  const timing = DEFAULT_SIDE_NOTCH_TIMING;
  let state = initialSideNotchState(true);

  // Brief 30ms brush across the edge cancels expand without leaving strip.
  state = reduceSideNotch(
    state,
    { type: "pointer-enter", vendor: "claude", now: 0 },
    timing,
  );
  state = reduceSideNotch(state, { type: "pointer-leave", now: 30 }, timing);
  assert.equal(state.layer, "strip");
  assert.equal(state.pending, null);

  // Once expanded, leaving and returning within 250ms stays expanded.
  state = reduceSideNotch(
    state,
    { type: "pointer-enter", vendor: "claude", now: 100 },
    timing,
  );
  state = reduceSideNotch(
    state,
    { type: "timer", now: 100 + SIDE_NOTCH_ENTER_MS },
    timing,
  );
  assert.equal(state.layer, "expanded");
  state = reduceSideNotch(state, { type: "pointer-leave", now: 200 }, timing);
  assert.equal(state.pending, "collapse-strip");
  state = reduceSideNotch(
    state,
    { type: "pointer-enter", vendor: "claude", now: 320 },
    timing,
  );
  assert.equal(state.layer, "expanded");
  assert.notEqual(state.pending, "collapse-strip");
});

test("envelopes stay click-only in strip state and disabling side-notch keeps numbers visible", () => {
  const timing = DEFAULT_SIDE_NOTCH_TIMING;
  let state = initialSideNotchState(true);

  // Hovering an envelope beside the narrow strip never unfolds or opens it.
  state = reduceSideNotch(
    state,
    { type: "hover-envelope", vendor: "claude", now: 0 },
    timing,
  );
  assert.equal(state.layer, "strip");
  assert.equal(state.envelopeVendor, null);

  // Clicking the envelope opens detail; clicking again closes and folds after 250ms.
  state = reduceSideNotch(
    state,
    { type: "click-envelope", vendor: "claude", now: 10 },
    timing,
  );
  assert.equal(state.layer, "detail");
  assert.equal(state.envelopeVendor, "claude");
  state = reduceSideNotch(
    state,
    { type: "click-envelope", vendor: "claude", now: 20 },
    timing,
  );
  assert.equal(state.layer, "expanded");
  assert.equal(state.pending, "collapse-strip");
  state = reduceSideNotch(
    state,
    { type: "timer", now: 20 + SIDE_NOTCH_LEAVE_MS },
    timing,
  );
  assert.equal(state.layer, "strip");

  // Disabling side-notch expands immediately and never folds back to strip.
  state = reduceSideNotch(
    state,
    { type: "set-enabled", enabled: false, now: 300 },
    timing,
  );
  assert.equal(state.layer, "expanded");
  state = reduceSideNotch(state, { type: "pointer-leave", now: 350 }, timing);
  assert.equal(state.layer, "expanded");
  assert.equal(state.pending, null);
});

test("reduceRestFold debounces hover enter/leave while urgent actions unfold immediately", () => {
  const timing = {
    enterDelayMs: SIDE_NOTCH_ENTER_MS,
    leaveDelayMs: SIDE_NOTCH_LEAVE_MS,
  };
  let fold = initialRestFoldState(true);
  assert.equal(fold.folded, true);

  fold = reduceRestFold(
    fold,
    { type: "sync", resting: false, urgent: false, now: 0 },
    timing,
  );
  assert.equal(fold.folded, true);
  assert.equal(fold.pending, "unfold");
  fold = reduceRestFold(
    fold,
    { type: "sync", resting: true, urgent: false, now: 30 },
    timing,
  );
  assert.equal(fold.folded, true);
  assert.equal(fold.pending, null);

  // Urgent reasons (detail click, alert, drag, typing) unfold at 0ms.
  fold = reduceRestFold(
    fold,
    { type: "sync", resting: false, urgent: true, now: 50 },
    timing,
  );
  assert.equal(fold.folded, false);
  assert.equal(fold.pending, null);

  // Returning to rest waits 250ms before folding.
  fold = reduceRestFold(
    fold,
    { type: "sync", resting: true, urgent: false, now: 100 },
    timing,
  );
  assert.equal(fold.folded, false);
  assert.equal(fold.pending, "fold");
  fold = reduceRestFold(fold, { type: "timer", now: 349 }, timing);
  assert.equal(fold.folded, false);
  fold = reduceRestFold(fold, { type: "timer", now: 350 }, timing);
  assert.equal(fold.folded, true);
});

test("side-notch defaults, ~24px/8px geometry, 150–200ms motion, light/dark, and folded envelopes", () => {
  assert.equal(defaultHUDConfig.autoHide, true);
  assert.equal(defaultHUDConfig.restStyle, "logos");
  assert.ok(REST_MS >= 150 && REST_MS <= 200);

  const metrics = { logo: 12, gap: 10, radius: 15 };
  const logos = logoStrip(metrics, { sideNotch: true });
  assert.equal(logos.mark, 24);
  assert.equal(logos.pad, 8);

  const screen = { width: 1440, height: 900 };
  const leftStrip = { x: 0, y: 300, width: 78, height: 180 };
  const foldedLeft = restShape(
    "logos",
    { restBarLength: 64, restBarThickness: 4 },
    leftStrip,
    "left",
    screen,
    metrics,
    3,
    { sideNotch: true },
  );
  // 24px icon + 8px padding each side = 40px wide, flush against left edge.
  assert.equal(foldedLeft.x, 0);
  assert.equal(foldedLeft.width, 40);
  assert.equal(innerCorners("left", logos.radius), "0 14px 14px 0");
  assert.equal(innerCorners("top", logos.radius), "0 0 14px 14px");

  // Envelopes in folded strip state sit beside the 40px narrow strip, never clipped.
  const centers = restLogoCenters(logos, 3);
  const placements = layoutConstellaEnvelopes({
    edge: "left",
    strip: foldedLeft,
    metrics: {
      centers,
      mark: logos.mark,
      padding: {
        top: logos.pad,
        right: logos.pad,
        bottom: logos.pad,
        left: logos.pad,
      },
    },
    vendorKeys: ["claude", "openai", "antigravity"],
    counts: { claude: 1 },
    surfaceVisible: false,
    screen,
  });
  assert.equal(placements.length, 1);
  assert.equal(placements[0].rect.x, foldedLeft.width + 6);
  assert.ok(placements[0].rect.x < leftStrip.width);

  // Reduced motion drops transitions; dark & light both paint side-notch shadow.
  const restObj = {
    style: "logos" as const,
    edge: "left" as const,
    folded: true,
    shape: foldedLeft,
    zone: restZone(foldedLeft, "left"),
    logos,
    bar: null,
    glow: null,
    reduceMotion: true,
  };
  const reducedStyle = restingDockStyle(restObj, { light: true, alpha: 1 });
  assert.equal(reducedStyle.transition, undefined);
  assert.equal(reducedStyle.borderRadius, "0 14px 14px 0");
  assert.ok(typeof reducedStyle.boxShadow === "string");

  const sizes = { mark: 22, logo: 12, labelGap: 5, bar: 0, label: 28, font: 9 };
  const markCompact = compactMark(true, sizes, false, logos.mark);
  assert.equal(markCompact.mark.width, 24);
  assert.equal(markCompact.logo.transform, undefined);
  assert.equal(markCompact.figures.maxWidth, 0);

  const markExpanded = compactMark(false, sizes, false, logos.mark);
  assert.equal(markExpanded.mark.width, 22);
  assert.equal(markExpanded.logo.transform, "scale(0.5)");
});

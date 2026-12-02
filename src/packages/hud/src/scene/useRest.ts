import { useEffect, useState } from "react";
import type { HUDRect, StripMetrics } from "../geometry";
import type { GlowAlert } from "../glow-alert";
import type { HUDConfig, HUDEdge, HUDVendor } from "../model";
import {
  SIDE_NOTCH_ENTER_MS,
  SIDE_NOTCH_LEAVE_MS,
  initialRestFoldState,
  reduceRestFold,
} from "./hud-layer-machine";
import {
  barGlow,
  barPaint,
  foldStyle,
  logoStrip,
  mayRest,
  restShape,
  restZone,
  type Rest,
  type RestGate,
} from "./rest";

/** This screen's Simple dock at rest, or nothing for a dock that never
 * folds. It debounces enter/leave so edge jitter never chatters, unfolds
 * immediately for urgent needs (detail click, alerts, drag, typing), and
 * folds back after at least the leave delay once idle. */
export function useRest({
  config,
  gate,
  strip,
  edge,
  screen,
  metrics,
  vendors,
  light,
  reduceMotion,
  glow,
  sideNotch = false,
}: {
  config: HUDConfig;
  gate: RestGate;
  strip: HUDRect;
  edge: HUDEdge;
  screen: { width: number; height: number };
  metrics: StripMetrics;
  vendors: HUDVendor[];
  light: boolean;
  reduceMotion: boolean;
  /** The notch's glow, which a bar wears: hidden for now (tray, ⌥⌘H), its
   * colours and the alert it flashes. */
  glow: { hidden: boolean; colors: string[]; alert: GlowAlert | null };
  /** Constella side-notch styling (~24px icons, ~8px side padding, 60/250ms debounce). */
  sideNotch?: boolean;
}): Rest | undefined {
  const style = foldStyle(config);
  const useSideNotch = Boolean(sideNotch && style === "logos");
  const resting = style !== null && mayRest(gate);
  const urgent =
    style !== null &&
    (gate.open ||
      gate.cardVisible ||
      gate.alert ||
      gate.ends ||
      gate.dragging ||
      gate.guide ||
      gate.typing);
  const enterDelayMs = useSideNotch ? SIDE_NOTCH_ENTER_MS : 0;
  const leaveDelayMs = useSideNotch
    ? Math.max(SIDE_NOTCH_LEAVE_MS, config.collapseDelayMs)
    : Math.max(0, config.collapseDelayMs);

  // A HUD that starts with nothing to show starts folded.
  const [foldState, setFoldState] = useState(() =>
    initialRestFoldState(resting),
  );

  useEffect(() => {
    setFoldState((current) =>
      reduceRestFold(
        current,
        { type: "sync", resting, urgent, now: performance.now() },
        { enterDelayMs, leaveDelayMs },
      ),
    );
  }, [resting, urgent, enterDelayMs, leaveDelayMs]);

  useEffect(() => {
    if (foldState.pending === null || foldState.deadline === null) return;
    const deadline = foldState.deadline;
    const wait = Math.max(1, Math.ceil(deadline - performance.now()));
    const timer = setTimeout(() => {
      setFoldState((current) =>
        reduceRestFold(
          current,
          { type: "timer", now: Math.max(performance.now(), deadline) },
          { enterDelayMs, leaveDelayMs },
        ),
      );
    }, wait);
    return () => clearTimeout(timer);
  }, [foldState.pending, foldState.deadline, enterDelayMs, leaveDelayMs]);

  if (!style) return undefined;
  const options = useSideNotch ? { sideNotch: true } : undefined;
  const shape = restShape(
    style,
    config,
    strip,
    edge,
    screen,
    metrics,
    vendors.length,
    options,
  );
  return {
    style,
    edge,
    folded: foldState.folded && !urgent,
    sideNotch: useSideNotch,
    shape,
    zone: restZone(shape, edge),
    logos: logoStrip(
      metrics,
      useSideNotch ? { sideNotch: true, config } : undefined,
    ),
    bar: style === "bar" ? barPaint(config, light) : null,
    glow: barGlow(style, config, glow, vendors),
    reduceMotion,
  };
}

import {
  useCallback,
  useEffect,
  useMemo,
  type MutableRefObject,
  type RefObject,
} from "react";
import type { Approval, IslandEvent } from "@agent-hud/protocol";
import type { HUDRect, StripMetrics } from "../geometry";
import type { HUDConfig, HUDEdge, HUDVendor } from "../model";
import {
  activeStripHitGeometry,
  findVendorUnderPointer,
  isHUDInteractiveTarget,
  pointInAnyRect,
  type HUDNativePointer,
} from "./hud-pointer-hit";
import type { Rest } from "./rest";
import { useAlertPresentation } from "./useAlertPresentation";
import type { HUDDragPreview } from "./useHUDDrag";

export type { HUDNativePointer } from "./hud-pointer-hit";

export interface UseHUDInteractionArgs {
  config: HUDConfig;
  edge: HUDEdge;
  strip: HUDRect;
  metrics: StripMetrics;
  vendors: HUDVendor[];
  width: number;
  height: number;
  scene: RefObject<HTMLElement | null>;
  open: boolean;
  hoverPhase?: string;
  hovered: string | null;
  pointerInside: boolean;
  dragVisual: boolean;
  dragPreview?: HUDDragPreview | null;
  dragCandidate: MutableRefObject<{ armed: boolean; started: boolean } | null>;
  suppressDragClick: MutableRefObject<boolean>;
  suppressHover: MutableRefObject<boolean>;
  hoverInside: MutableRefObject<boolean>;
  enter: () => void;
  leave: () => void;
  forceOpen: () => void;
  collapse: () => void;
  setHovered: (value: string | null) => void;
  setPinned: (value: boolean) => void;
  setPointerInside: (value: boolean) => void;
  request?: Approval;
  event?: IslandEvent;
  inUsagePanel?: boolean;
  typing?: boolean;
  nativePointer?: HUDNativePointer;
  onConfigure?: () => void;
  onStats?: () => void;
  /** Escape only ends an agent's edit hold; the panel is left to the hover. */
  onEscape?: () => void;
  ends?: { showing: boolean; hovered: string | null };
  constellaMode?: boolean;
  pinned?: boolean;
  envelopeRects?: readonly HUDRect[];
  onCloseConstella?: () => void;
  rest?: Rest;
}

export function useHUDInteraction({
  config,
  edge,
  strip,
  metrics,
  vendors,
  width,
  height,
  scene,
  open,
  hoverPhase,
  hovered,
  pointerInside,
  dragVisual,
  dragPreview,
  dragCandidate,
  suppressDragClick,
  suppressHover,
  hoverInside,
  enter,
  leave,
  forceOpen,
  collapse,
  setHovered,
  setPinned,
  setPointerInside,
  request,
  event,
  inUsagePanel = false,
  typing = false,
  nativePointer,
  onConfigure,
  onStats,
  onEscape,
  ends,
  constellaMode = false,
  pinned = false,
  envelopeRects,
  onCloseConstella,
  rest,
}: UseHUDInteractionArgs) {
  useEffect(() => {
    if (typing) forceOpen();
    else if (!pointerInside) leave();
  }, [typing]);

  useEffect(() => {
    if (!open) setPinned(false);
  }, [open, setPinned]);

  useEffect(() => {
    collapse();
    setPinned(false);
    setHovered(null);
  }, [config.mode, config.edge, config.separatesAgents]);

  useAlertPresentation({
    config,
    open,
    pointerInside,
    typing,
    dragVisual,
    dragCandidate,
    suppressHover,
    enter,
    leave,
    forceOpen,
    collapse,
    setPinned,
    request,
    event,
    inUsagePanel,
    ends,
  });

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onEscape?.();
        if (constellaMode && (pinned || open)) {
          onCloseConstella?.();
          setPinned(false);
          suppressHover.current = true;
          collapse();
        }
      }
      if (event.key === "Alt" && pointerInside && !suppressHover.current)
        enter();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [
    enter,
    pointerInside,
    suppressHover,
    onEscape,
    constellaMode,
    pinned,
    open,
    onCloseConstella,
    setPinned,
    collapse,
  ]);

  function vendorUnderPointer(event: { clientX: number; clientY: number }) {
    const hit = activeStripHitGeometry(
      strip,
      metrics.centers,
      vendors.length,
      rest,
    );
    return findVendorUnderPointer({
      clientX: event.clientX,
      clientY: event.clientY,
      bounds: scene.current?.getBoundingClientRect(),
      mode: config.mode,
      edge,
      strip: hit.strip,
      centers: hit.centers,
      vendors,
    });
  }

  function followMark(event: { clientX: number; clientY: number }) {
    if (dragCandidate.current || dragPreview) return;
    const key = vendorUnderPointer(event);
    if (key && key !== hovered) setHovered(key);
  }

  /** At the very top of the screen, the pointer opens the panel at once. */
  function openAtTop(event: {
    clientX: number;
    clientY: number;
    altKey: boolean | null;
  }) {
    if (
      !config.openImmediatelyAtTop ||
      edge !== "top" ||
      (hoverPhase !== "opening" && hoverPhase !== "collapsed") ||
      suppressHover.current ||
      (config.requiresOptionToOpen && !event.altKey && !hoverInside.current)
    )
      return;
    const bounds = scene.current?.getBoundingClientRect();
    const x = event.clientX - (bounds?.left ?? 0);
    const y = event.clientY - (bounds?.top ?? 0);
    if (x >= strip.x && x <= strip.x + strip.width && y <= 1) forceOpen();
  }

  function entered(optionDown = false) {
    setPointerInside(true);
    if (
      !suppressHover.current &&
      !dragVisual &&
      (open ||
        hoverInside.current ||
        !config.requiresOptionToOpen ||
        optionDown)
    )
      enter();
  }

  function exited() {
    setPointerInside(false);
    if (!dragCandidate.current && !dragPreview) suppressHover.current = false;
    if (!typing) leave();
  }

  useEffect(() => {
    if (!nativePointer) return;
    if (!nativePointer.inside || !nativePointer.point) {
      exited();
      return;
    }
    if (dragVisual || dragCandidate.current) return;
    const pt = nativePointer.point;
    const onEnvelope = pointInAnyRect(pt, envelopeRects);
    if (onEnvelope && !open) return;
    const bounds = scene.current?.getBoundingClientRect();
    const client = {
      clientX: pt.x + (bounds?.left ?? 0),
      clientY: pt.y + (bounds?.top ?? 0),
    };
    if (!onEnvelope) {
      followMark(client);
      entered(nativePointer.altKey === true);
      openAtTop({ ...client, altKey: nativePointer.altKey });
    }
  }, [
    nativePointer,
    dragVisual,
    config.mode,
    edge,
    hoverPhase,
    strip.x,
    strip.width,
    rest?.folded,
    config.requiresOptionToOpen,
    config.openImmediatelyAtTop,
    width,
    height,
    open,
    envelopeRects,
  ]);

  const domExited = (event?: { relatedTarget?: EventTarget | null }) => {
    if (nativePointer) return;
    if (isHUDInteractiveTarget(event?.relatedTarget)) return;
    exited();
  };

  function pin(key?: string) {
    if (
      dragCandidate.current?.armed ||
      dragPreview ||
      suppressDragClick.current
    )
      return;
    if (
      (!config.separatesAgents && !constellaMode) ||
      config.mode === "notch" ||
      request ||
      event
    )
      return;
    if (constellaMode && pinned && key && key === hovered) {
      onCloseConstella?.();
      setPinned(false);
      suppressHover.current = true;
      collapse();
      return;
    }
    onCloseConstella?.();
    if (key) setHovered(key);
    setPinned(true);
    forceOpen();
  }

  const handoff = useCallback(
    (callback?: () => void) => {
      suppressHover.current = true;
      collapse();
      callback?.();
    },
    [collapse, suppressHover],
  );
  const configurePanel = useMemo(
    () => (onConfigure ? () => handoff(onConfigure) : undefined),
    [onConfigure, handoff],
  );
  const showPanelStats = useMemo(
    () => (onStats ? () => handoff(onStats) : undefined),
    [onStats, handoff],
  );

  return {
    vendorUnderPointer,
    followMark,
    entered,
    domExited,
    pin,
    openAtTop,
    handoff,
    configurePanel,
    showPanelStats,
  };
}

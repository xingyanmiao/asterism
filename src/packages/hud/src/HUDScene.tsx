import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useReducedMotion } from "motion/react";
import type { Snapshot } from "@agent-hud/protocol";
export { HUDArtwork as HUDLogo } from "./HUDArtwork";
import { DockMemory, type Direction } from "./bots/mark-director";
import { HUDExpandedSurface } from "./scene/HUDExpandedSurface";
import { HUDMarkStrip } from "./scene/HUDMarkStrip";
import type { HUDFlightCommand } from "./scene/flight-queue";
import { NotchGlow } from "./scene/NotchSurface";
import { SceneOverlays } from "./scene/SceneOverlays";
import {
  useHUDDrag,
  type HUDDragPreview,
  type HUDDragStartArgs,
} from "./scene/useHUDDrag";
import {
  useHUDInteraction,
  type HUDNativePointer,
} from "./scene/useHUDInteraction";
import { useHUDLayout } from "./scene/useHUDLayout";
import { usePanelCommand } from "./scene/usePanelCommand";
import { useDomTyping } from "./scene/useDomTyping";
import { useEditHold } from "./scene/useEditHold";
import { useHeldFrame } from "./scene/useHeldFrame";
import { MeasuringCopy } from "./scene/MeasuringCopy";
import { useDockEnds } from "./ends/useDockEnds";
import { useEndPanels } from "./ends/useEndPanels";
import { useInspectView } from "./inspect/useClipEnd";
import { RestingStrip } from "./scene/RestingStrip";
import { useRest } from "./scene/useRest";
import { resolveHUDLayer } from "./scene/hud-layer-machine";
import { HoverFloor, SceneBackdrop } from "./scene/SceneFloors";
import { usePanelHandoffs } from "./scene/usePanelHandoffs";
import { useScenePanel } from "./scene/useScenePanel";
import { useSceneAlerts } from "./scene/useSceneAlerts";
import { useGlowColors } from "./scene/useGlowColors";
import { useStripMetrics } from "./scene/useStripMetrics";
import { useSceneWidth, useSystemLight } from "./scene/useSceneMeasures";
import {
  useConstellaHud,
  useConstellaSceneEnvelopes,
} from "./scene/useConstellaHud";
import type { ConstellaHudData } from "./constella-hud-data";
import type { HUDGuide } from "./GuideDock";
import { usePanelServices } from "./PanelContext";
import type { HUDRect } from "./geometry";
import { useHoverMachine } from "./hover";
import {
  defaultHUDConfig,
  HUD_METRICS,
  configuredVendors,
  type HUDConfig,
  type HUDDecision,
  type HUDUpdateNotice,
} from "./model";
import {
  ListedSessionsContext,
  type StatsTarget,
} from "./panel/listed-sessions";
import { HUDGroundProvider } from "./ground";

export type {
  HUDConfig,
  HUDDecision,
  HUDEdge,
  HUDMode,
  HUDUpdateNotice,
} from "./model";
export { defaultHUDConfig, HUD_METRICS } from "./model";
export type { HUDDragPreview, HUDDragStartArgs } from "./scene/useHUDDrag";
export type { HUDNativePointer } from "./scene/useHUDInteraction";
export type { HUDFlight, HUDFlightCommand } from "./scene/flight-queue";

export interface HUDSceneProps {
  snapshot: Snapshot;
  config: HUDConfig;
  onConfigure?: () => void;
  onStats?: (target?: StatsTarget) => void;
  /** The product's newer version, and the way to it (the panel footer's arrow). */
  update?: HUDUpdateNotice | null;
  onUpdate?: () => void;
  /** The native host owns movement, edge snapping and configuration commits. */
  onDragStart?: (args: HUDDragStartArgs) => void | Promise<void>;
  /** Incremented by the host after its global mouse-button owner ends a drag. */
  dragEndSequence?: number;
  /** Transient native placement; it never changes the saved source configuration. */
  dragPreview?: HUDDragPreview | null;
  nativePointer?: HUDNativePointer;
  /** Whether the global pointer currently resides on this HUD's screen. */
  underPointer?: boolean;
  /** Whether an editable text field inside this HUD holds keyboard focus. */
  textFocused?: boolean;
  botDirections?: Record<string, Direction>;
  onBotLooked?: (keys: string[] | null) => void;
  glowHidden?: boolean;
  /** Host-measured camera housing in this viewport's logical coordinates. */
  notchFrame?: HUDRect;
  onRequestDecision?: (
    id: string,
    decision: HUDDecision,
  ) => void | Promise<void>;
  className?: string;
  height?: number;
  /** Parent-owned scenery, such as a desktop wallpaper. It never receives pointer events. */
  renderBackdrop?: ReactNode;
  /** A host's order to open or close the usage panel, as a demo script's
   * panel step gives (Open DemoScriptRunner: island forceOpen/forceCollapse).
   * Each new `sequence` is one order. */
  panelCommand?: { open: boolean; sequence: number };
  /** Recent flights between two agents' marks or from the person's bubble, oldest first. */
  flights?: readonly HUDFlightCommand[];
  /** The guide's small window beside the resting HUD (GuideDock). */
  guide?: HUDGuide | null;
  /** Enable Constella's 3-layer HUD (collapsed max / hover all windows / click detail) & white envelopes. */
  constellaMode?: boolean;
  constellaData?: ConstellaHudData | null;
  onConstellaRefresh?: () => void;
}

/**
 * A DOM renderer of one screen's HUD. The host owns native windows and their screen coordinates.
 * Geometry, hover timing, logo identity, three modes and the approval surface follow the Swift source.
 * See docs/parity-audit.md for the remaining native and data-model differences.
 */
export function HUDScene({
  snapshot,
  config: supplied,
  onConfigure,
  onStats,
  update,
  onUpdate,
  onDragStart,
  dragEndSequence = 0,
  dragPreview,
  nativePointer,
  underPointer = true,
  textFocused = false,
  botDirections,
  onBotLooked,
  glowHidden = false,
  notchFrame,
  onRequestDecision,
  className = "",
  height = 440,
  renderBackdrop,
  panelCommand,
  flights,
  guide,
  constellaMode = false,
  constellaData,
  onConstellaRefresh,
}: HUDSceneProps) {
  const sourceConfig = useMemo(
    () => ({ ...defaultHUDConfig, ...supplied }),
    [supplied],
  );
  const config = useMemo(
    () => ({ ...sourceConfig, ...dragPreview }),
    [sourceConfig, dragPreview],
  );
  const reduced = useReducedMotion();
  const reduceMotion = Boolean(
    reduced || !config.animations || !snapshot.settings.animations,
  );
  const ends = useDockEnds(reduceMotion);
  const id = useId().replaceAll(":", "");
  const scene = useRef<HTMLElement>(null);
  const dockMemory = useRef(new DockMemory());
  const width = useSceneWidth(scene);
  const [contentHeight, setContentHeight] = useState<number>(
    HUD_METRICS.defaultPanelHeight,
  );
  const systemLight = useSystemLight();
  const [hovered, setHovered] = useState<string | null>(null);
  const [pinned, setPinned] = useState(false);
  const [pointerInside, setPointerInside] = useState(false);
  const { domTyping, checkDomTyping } = useDomTyping(scene);
  // A browser pick, ⌥Z or the markup window closing holds the clip window up, as typing does.
  const inspected = useInspectView(pointerInside, ends.setHovered);
  const typing = Boolean(textFocused || domTyping || inspected.hold);
  const suppressHover = useRef(false);
  const hover = useHoverMachine(config);
  const panelServices = usePanelServices();
  const constella = useConstellaHud({
    constellaMode,
    constellaData,
    snapshot,
    config,
    silenced: glowHidden || Boolean(snapshot.status?.paused),
  });
  const baseVendors = useMemo(
    () => configuredVendors(snapshot, config),
    [snapshot, config.mode, config.panelLayout.order, config.panelLayout.hud],
  );
  const vendors = constella.vendors ?? baseVendors;
  const { holdActive, endHold, enter, leave } = useEditHold({
    hover,
    panelServices,
    config,
    vendors,
    hovered,
    setHovered,
    setPinned,
  });
  const { state, forceOpen, collapse } = hover;
  usePanelCommand(panelCommand, {
    config,
    vendors,
    setHovered,
    setPinned,
    forceOpen,
    collapse,
  });
  const open = hover.open || holdActive;
  const panels = useEndPanels(config, ends.hovered, open, inspected, {
    flights,
    sessions: snapshot.sessions,
  });

  const safeSceneHeight = Math.max(180, height);
  const screen = { width, height: safeSceneHeight };
  const {
    dragVisual,
    dragging,
    dragCandidate,
    suppressDragClick,
    considerDrag,
  } = useHUDDrag({
    snapshot,
    sourceConfig,
    notchFrame,
    screen,
    scene,
    onDragStart: onDragStart
      ? (args: HUDDragStartArgs) => {
          endHold();
          return onDragStart(args);
        }
      : undefined,
    dragPreview,
    dragEndSequence,
    open,
    forceOpen,
    leave,
    collapse,
    setPointerInside,
    setPinned,
    setHovered,
    suppressHover,
    sideNotch: constella.enabled,
  });

  useEffect(() => {
    if (open)
      onBotLooked?.(config.separatesAgents && hovered ? [hovered] : null);
    if (!open && constella.openedEnvelopeVendor) constella.closeEnvelope();
  }, [open, hovered, config.separatesAgents]);
  useEffect(() => {
    if (constella.enabled && pinned) onConstellaRefresh?.();
  }, [constella.enabled, pinned, hovered]);

  const glowColors = useGlowColors(vendors, snapshot);
  const metrics = useStripMetrics(
    config,
    vendors,
    snapshot.settings.quotaDisplay,
    constella.enabled,
  );
  const alerts = useSceneAlerts({
    snapshot,
    config: constella.enabled ? { ...config, hidesMessages: true } : config,
    vendors,
    held: pointerInside || typing,
    silenced: glowHidden || Boolean(snapshot.status?.paused),
    underPointer,
    open,
    ends: { ...ends, panels },
  });
  const { requests, news, request, event, glowFlash, inUsagePanel } = alerts;
  const { endView, counts } = alerts;

  const layout = useHUDLayout({
    config,
    snapshot,
    vendors,
    metrics,
    screen,
    notchFrame,
    contentHeight,
    systemLight,
    open,
    pinned,
    dragging,
    reduceMotion,
    hovered,
    request,
    event,
    inUsagePanel,
    requestsCount: requests.length,
    ends: { view: endView, counts },
    constella,
  });
  const { edge, strip, light, focusedVendor, frame, cardVisible } = layout;

  // A Simple dock that rests folds while nothing needs it.
  const rest = useRest({
    config,
    strip,
    edge,
    screen,
    metrics,
    vendors,
    light,
    reduceMotion,
    sideNotch: constella.enabled,
    glow: { hidden: glowHidden, colors: glowColors, alert: glowFlash },
    gate: {
      open: open || pinned || Boolean(constella.openedEnvelopeVendor),
      pointerInside,
      cardVisible,
      alert:
        Boolean(request || event || requests.length) ||
        vendors.some((vendor) => vendor.waiting > 0),
      ends:
        Boolean(endView) ||
        ends.flights.length > 0 ||
        Object.values(counts).some(Boolean),
      dragging: Boolean(dragVisual || dragPreview),
      guide: Boolean(guide),
      typing,
    },
  });
  const hudLayer = resolveHUDLayer({
    sideNotchEnabled: rest?.style === "logos",
    folded: Boolean(rest?.folded),
    surfaceOpen: open,
    pinned,
    hoveredVendor: hovered,
    envelopeOpen: Boolean(constella.openedEnvelopeVendor),
    dragging,
  });
  const constellaEnvelopes = useConstellaSceneEnvelopes({
    constella,
    mode: config.mode,
    edge,
    strip,
    metrics,
    rest,
    vendors,
    frame,
    cardVisible,
    screen,
    setHovered,
    setPinned,
    suppressHover,
    forceOpen,
    collapse,
  });
  const { heldFrame, trackPointer } = useHeldFrame({
    cardVisible,
    pointerInside,
    dragging,
    frame,
    strip,
    nativePointer,
    scene,
  });

  const {
    vendorUnderPointer,
    followMark,
    entered,
    domExited,
    pin,
    openAtTop,
    handoff,
    configurePanel,
    showPanelStats,
  } = useHUDInteraction({
    config,
    edge,
    strip,
    metrics,
    vendors,
    width,
    height,
    scene,
    open,
    hoverPhase: state.phase,
    hovered,
    pointerInside,
    dragVisual,
    dragPreview,
    dragCandidate,
    suppressDragClick,
    suppressHover,
    hoverInside: hover.inside,
    enter,
    leave,
    forceOpen,
    collapse,
    setHovered,
    setPinned,
    setPointerInside,
    request,
    event,
    inUsagePanel,
    typing,
    nativePointer,
    onConfigure,
    onStats,
    onEscape: endHold,
    ends: { showing: Boolean(endView), hovered: ends.hovered },
    constellaMode: constella.enabled,
    pinned,
    envelopeRects: constellaEnvelopes.rects,
    onCloseConstella: constella.closeEnvelope,
    rest,
  });

  const { openSettings, listedSessions, footer } = usePanelHandoffs({
    endHold,
    handoff,
    openSettingsPage: panelServices?.openSettingsPage,
    onStats,
    configurePanel,
    showPanelStats,
    onUpdate,
  });
  const { panelBody, measured } = useScenePanel({
    snapshot,
    config,
    panels,
    light,
    handoff,
    ...alerts,
    decide: onRequestDecision,
    openSettings,
    onStats: showPanelStats,
    open,
    pinned,
    phase: state.phase,
    pointerInside,
    focusedVendor,
    footer,
    update,
    delivery: layout.delivery,
    services: panelServices,
    listed: listedSessions,
    constella,
    onCloseDetail: constellaEnvelopes.closeSurface,
    onConstellaRefresh,
  });
  return (
    <HUDGroundProvider look={config}>
      <ListedSessionsContext.Provider value={listedSessions}>
        <section
          ref={scene}
          className={`hud-scene ${className}`}
          data-mode={config.mode}
          data-edge={edge}
          data-layer={hudLayer}
          data-hover={state.phase}
          data-open={open}
          data-pinned={pinned}
          data-appearance={light ? "light" : "dark"}
          data-skin={config.skin === "crayon" ? "crayon" : "classic"}
          aria-label={`星汇 Asterism ${config.mode === "notch" ? "Classic" : "Simple"} preview`}
          style={{
            position: "relative",
            height: safeSceneHeight,
            width: "100%",
            overflow: "hidden",
            isolation: "isolate",
            fontFamily:
              '-apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif',
            color: light ? "#1c1c1e" : "#f2f2f7",
            cursor: dragVisual ? "grabbing" : undefined,
          }}
          onFocusCapture={checkDomTyping}
          onBlurCapture={() => queueMicrotask(checkDomTyping)}
          onPointerMoveCapture={trackPointer}
          onPointerLeave={domExited}
        >
          <MeasuringCopy
            measured={measured}
            body={panelBody}
            width={layout.measurementWidth}
            padding={layout.bodyPadding}
            onHeight={setContentHeight}
          />
          <SceneBackdrop>{renderBackdrop}</SceneBackdrop>
          {config.mode === "notch" && config.glowEnabled && !glowHidden && (
            <NotchGlow
              geometry={layout.notchGeometry}
              config={config}
              vendors={vendors}
              colors={glowColors}
              reduceMotion={reduceMotion}
              alert={glowFlash}
            />
          )}
          <HoverFloor
            frame={cardVisible && pointerInside && !dragging ? heldFrame : null}
            native={Boolean(nativePointer)}
            entered={entered}
            domExited={domExited}
          />
          <HUDExpandedSurface
            config={config}
            edge={edge}
            cardVisible={cardVisible}
            detached={layout.detached}
            peek={layout.peek}
            simplePeek={layout.simplePeek}
            open={open}
            reduceMotion={reduceMotion}
            dragging={dragging}
            frame={frame}
            strip={strip}
            flush={metrics.sideNotch}
            flared={layout.flared}
            surfaceFlare={layout.surfaceFlare}
            metricsRadius={metrics.radius}
            targetSize={layout.targetSize}
            notchGeometry={layout.notchGeometry}
            light={light}
            fill={layout.fill}
            outline={layout.outline}
            shadow={layout.shadow}
            nativePointer={nativePointer}
            entered={entered}
            domExited={domExited}
            focusedVendor={focusedVendor}
            focusedConstellaAgent={layout.focusedConstellaAgent}
            scale={layout.scale}
            peekTuck={layout.peekTuck}
            pin={pin}
            request={request}
            event={event}
            requests={requests}
            snapshot={snapshot}
            forceOpen={forceOpen}
            dismissNews={news.dismiss}
            showPanelStats={showPanelStats}
            surfacePadding={layout.surfacePadding}
            inUsagePanel={inUsagePanel}
            onBodyHeight={layout.onBodyHeight}
          >
            {panelBody(snapshot, layout.bodyMaxHeight)}
          </HUDExpandedSurface>
          <RestingStrip
            strip={strip}
            grab={layout.grab}
            draggable={Boolean(onDragStart)}
            dragVisual={dragVisual}
            considerDrag={considerDrag}
            suppressDragClick={suppressDragClick}
            nativePointer={nativePointer}
            followMark={followMark}
            entered={entered}
            domExited={domExited}
            openAtTop={openAtTop}
            vendorUnderPointer={vendorUnderPointer}
            hovered={hovered}
            pin={pin}
            rest={rest}
          >
            <HUDMarkStrip
              id={id}
              config={config}
              edge={edge}
              strip={strip}
              metrics={metrics}
              vendors={vendors}
              cardVisible={cardVisible}
              light={light}
              fill={layout.fill}
              outline={layout.outline}
              marginStyle={layout.marginStyle}
              dragVisual={dragVisual}
              hovered={hovered}
              pointerInside={pointerInside}
              open={open}
              sender={layout.sender}
              focusedVendor={focusedVendor}
              botDirections={botDirections}
              dockMemory={dockMemory}
              nativePointer={nativePointer}
              reduceMotion={reduceMotion}
              setHovered={setHovered}
              forceOpen={forceOpen}
              pin={pin}
              rest={rest}
            />
          </RestingStrip>
          <SceneOverlays
            id={id}
            ends={ends}
            counts={counts}
            fade={news.ends.fade}
            panels={panels}
            config={config}
            layout={layout}
            screen={screen}
            showingEnd={Boolean(endView)}
            dragging={dragging}
            reduceMotion={reduceMotion}
            nativePointer={nativePointer}
            scene={scene}
            collapsed={state.phase === "collapsed"}
            pointerInside={pointerInside}
            open={open}
            dragVisual={dragVisual}
            entered={entered}
            domExited={domExited}
            forceOpen={forceOpen}
            envelopePlacements={constellaEnvelopes.placements}
            openedEnvelopeVendor={constella.openedEnvelopeVendor}
            onClickEnvelope={constellaEnvelopes.onClickEnvelope}
            guide={guide}
          />
        </section>
      </ListedSessionsContext.Provider>
    </HUDGroundProvider>
  );
}

export default HUDScene;

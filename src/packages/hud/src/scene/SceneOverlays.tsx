// Secondary overlays rendered above the HUD strip: DockEnds, ConstellaEnvelopes,
// FlightLayer, GuideDock, and HUDInstructions.
import type { RefObject } from "react";
import type { ConstellaEnvelopePlacement } from "../constella-envelope";
import { DockEnds } from "../ends/DockEnds";
import type { EndSide } from "../ends/end-geometry";
import type { DockEndsState } from "../ends/useDockEnds";
import type { EndPanels } from "../ends/useEndPanels";
import type { EndFade } from "../ends/useParkedEnds";
import { GuideDock, type HUDGuide } from "../GuideDock";
import type { HUDConfig } from "../model";
import { ConstellaEnvelopes } from "./ConstellaEnvelopes";
import { FlightLayer } from "./FlightLayer";
import { HUDInstructions } from "./HUDInstructions";
import { CrayonHudFilters } from "../skins/crayon/CrayonHudFilters";
import { isCrayonSkin } from "../skins/crayon/skin.ts";
import type { useHUDLayout } from "./useHUDLayout";
import type { HUDNativePointer } from "./useHUDInteraction";

export function SceneOverlays({
  id,
  ends,
  counts,
  fade,
  panels,
  config,
  layout,
  screen,
  showingEnd,
  dragging,
  reduceMotion,
  nativePointer,
  scene,
  collapsed,
  pointerInside,
  open,
  dragVisual,
  entered,
  domExited,
  forceOpen,
  envelopePlacements,
  openedEnvelopeVendor,
  onClickEnvelope,
  guide,
}: {
  id: string;
  ends: DockEndsState;
  counts: Record<EndSide, number>;
  fade: EndFade;
  panels: Pick<EndPanels, "clip" | "flight">;
  config: HUDConfig;
  layout: ReturnType<typeof useHUDLayout>;
  screen: { width: number; height: number };
  showingEnd: boolean;
  dragging: boolean;
  reduceMotion: boolean;
  nativePointer?: HUDNativePointer;
  scene: RefObject<HTMLElement | null>;
  collapsed: boolean;
  pointerInside: boolean;
  open: boolean;
  dragVisual: boolean;
  entered: (optionDown?: boolean) => void;
  domExited: (event?: { relatedTarget?: EventTarget | null }) => void;
  forceOpen: () => void;
  envelopePlacements: readonly ConstellaEnvelopePlacement[];
  openedEnvelopeVendor: string | null;
  onClickEnvelope: (vendorKey: string) => void;
  guide?: HUDGuide | null;
}) {
  const { edge, strip, endRects, frame, cardVisible, light, fill, outline } =
    layout;
  return (
    <>
      <DockEnds
        ends={ends}
        geometry={endRects}
        counts={counts}
        fade={fade}
        clip={panels.clip}
        config={config}
        edge={edge}
        strip={strip}
        frame={frame}
        cardVisible={cardVisible}
        showing={showingEnd}
        dragging={dragging}
        light={light}
        fill={fill}
        outline={outline}
        reduceMotion={reduceMotion}
        nativePointer={nativePointer}
        scene={scene}
        collapsed={collapsed}
        pointerInside={pointerInside}
        entered={entered}
        domExited={domExited}
        forceOpen={forceOpen}
      />
      <ConstellaEnvelopes
        placements={envelopePlacements}
        openedVendor={openedEnvelopeVendor}
        edge={edge}
        dragging={dragging}
        light={light}
        reduceMotion={reduceMotion}
        onClickEnvelope={onClickEnvelope}
      />
      <FlightLayer
        {...panels.flight}
        mode={config.mode}
        edge={edge}
        strip={strip}
        places={endRects}
        scene={scene}
        botLogos={config.botLogos}
        reduceMotion={reduceMotion}
        light={light}
      />
      <GuideDock
        guide={guide}
        open={open}
        hidden={Boolean(dragVisual) || cardVisible}
        edge={edge}
        strip={strip}
        screen={screen}
        light={light}
        reduceMotion={reduceMotion}
      />
      <HUDInstructions id={`hud-instructions-${id}`} />
      {isCrayonSkin(config) && <CrayonHudFilters />}
    </>
  );
}

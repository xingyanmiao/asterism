import type { CSSProperties, MutableRefObject } from "react";
import type { DockMemory, Direction } from "../bots/mark-director";
import { horizontal, type HUDRect, type stripMetrics } from "../geometry";
import type { HUDConfig, HUDEdge, HUDVendor } from "../model";
import { Silhouette } from "./NotchSurface";
import type { Rest } from "./rest";
import { restingDockStyle } from "./rest-style";
import { SIDE_NOTCH_FLOAT_GAP } from "./simple-panel";
import type { HUDNativePointer } from "./useHUDInteraction";
import { useT } from "@agent-hud/ui/format-context";
import { AgentMark } from "./AgentMark";

export function HUDMarkStrip({
  id,
  config,
  edge,
  strip,
  metrics,
  vendors,
  cardVisible,
  light,
  fill,
  outline,
  marginStyle,
  dragVisual,
  hovered,
  pointerInside,
  open,
  sender,
  focusedVendor,
  botDirections,
  dockMemory,
  nativePointer,
  reduceMotion,
  setHovered,
  forceOpen,
  pin,
  rest,
}: {
  id: string;
  config: HUDConfig;
  edge: HUDEdge;
  strip: HUDRect;
  metrics: ReturnType<typeof stripMetrics>;
  vendors: HUDVendor[];
  cardVisible: boolean;
  light: boolean;
  fill: string;
  outline: string;
  marginStyle: CSSProperties;
  dragVisual: boolean;
  hovered: string | null;
  pointerInside: boolean;
  open: boolean;
  sender?: { source: string };
  focusedVendor?: HUDVendor;
  botDirections?: Record<string, Direction>;
  dockMemory: MutableRefObject<DockMemory>;
  nativePointer?: HUDNativePointer;
  reduceMotion: boolean;
  setHovered: (key: string | null) => void;
  forceOpen: () => void;
  pin: (key?: string) => void;
  /** How the dock rests, for a dock that folds. */
  rest?: Rest;
}) {
  const t = useT();

  return (
    <>
      {config.mode === "notch" ? (
        <div
          className="hud-classic-silhouette"
          aria-label={t("Hover to expand 星汇 Constella")}
          tabIndex={-1}
          role="button"
          aria-describedby={`hud-instructions-${id}`}
          onFocus={(event) => event.currentTarget.blur()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") forceOpen();
          }}
          style={{
            position: "absolute",
            left: -8,
            top: 0,
            width: strip.width + 16,
            height: strip.height,
            cursor: dragVisual ? "grabbing" : "default",
          }}
        >
          {config.hasNotch && cardVisible && light && (
            <Silhouette
              width={strip.width + 16}
              height={strip.height}
              edge="top"
              flare={8}
              radius={metrics.radius}
              fill="#000"
              outline={outline}
            />
          )}
        </div>
      ) : (
        <div
          className="hud-mark-strip"
          style={{
            position: "relative",
            boxSizing: "border-box",
            display: "flex",
            flexDirection: horizontal(edge) ? "row" : "column",
            alignItems: horizontal(edge) ? "center" : "flex-start",
            justifyContent: metrics.sideNotch ? "center" : "flex-start",
            gap: metrics.gap,
            ...(config.mode === "simple"
              ? {
                  ...(metrics.sideNotch
                    ? {
                        // Floats a little off the edge once expanded; only
                        // the folded strip at rest is a flush notch.
                        marginTop: edge === "top" ? SIDE_NOTCH_FLOAT_GAP : 0,
                        marginRight:
                          edge === "right" ? SIDE_NOTCH_FLOAT_GAP : 0,
                        marginBottom:
                          edge === "bottom" ? SIDE_NOTCH_FLOAT_GAP : 0,
                        marginLeft: edge === "left" ? SIDE_NOTCH_FLOAT_GAP : 0,
                        width:
                          metrics.width -
                          (horizontal(edge) ? 0 : SIDE_NOTCH_FLOAT_GAP),
                        height:
                          metrics.height -
                          (horizontal(edge) ? SIDE_NOTCH_FLOAT_GAP : 0),
                        borderRadius: metrics.radius,
                      }
                    : {
                        ...marginStyle,
                        width: metrics.width - (horizontal(edge) ? 0 : 3),
                        height: metrics.height - (horizontal(edge) ? 3 : 0),
                        borderRadius: metrics.radius,
                      }),
                  paddingTop: metrics.padding.top,
                  paddingRight: metrics.padding.right,
                  paddingBottom: metrics.padding.bottom,
                  paddingLeft: metrics.padding.left,
                  // The dock keeps its own ground while a panel or card is
                  // open; what opens is cut where the dock is.
                  background: fill,
                  border: 0,
                  boxShadow: `inset 0 0 0 1px ${outline}`,
                  backdropFilter: undefined,
                  ...restingDockStyle(rest, {
                    light,
                    alpha: 1 - config.solidTransparency,
                  }),
                }
              : {
                  width: strip.width,
                  height: strip.height,
                  alignItems: "center",
                  justifyContent: "center",
                }),
          }}
        >
          {vendors.map((vendor, index) => (
            <AgentMark
              key={vendor.key}
              vendor={vendor}
              index={index}
              config={config}
              edge={edge}
              strip={strip}
              metrics={metrics}
              light={light}
              dragVisual={dragVisual}
              hovered={hovered}
              pointerInside={pointerInside}
              open={open}
              sender={sender}
              focusedVendor={focusedVendor}
              botDirections={botDirections}
              dockMemory={dockMemory}
              nativePointer={nativePointer}
              reduceMotion={reduceMotion}
              setHovered={setHovered}
              pin={pin}
              compact={rest?.style === "logos" ? rest.folded : undefined}
              compactLogoSize={
                rest?.style === "logos" ? rest.logos.mark : undefined
              }
            />
          ))}
        </div>
      )}
    </>
  );
}

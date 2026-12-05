// White mini envelopes attached to AI icons when new messages arrive.
// Click-only: hovering NEVER opens them; they never auto-pop; they glide out of
// the way whenever a hover capsule or detail panel opens.
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import type { Snapshot } from "@agent-hud/protocol";
import {
  ENVELOPE_HEIGHT,
  ENVELOPE_WIDTH,
  type ConstellaEnvelopePlacement,
} from "../constella-envelope";
import type { TailItem } from "../ends/end-queue";
import { MessageRows } from "../ends/MessageRows";
import { NewsContent } from "../alerts/NewsContent";
import { useGround } from "../ground";
import { HUD_METRICS } from "../model";
import { hudPalette } from "../tokens";
import type { HUDEdge } from "../model";
import { envelopeExpiryKey } from "../constella-envelope-shards";
import { EnvelopeShards } from "./EnvelopeShards";
import { useEnvelopeExpiry } from "./useEnvelopeExpiry";

function WhiteEnvelopeGlyph({ light }: { light: boolean }) {
  const stroke = light ? "#3a3a3c" : "#1c1c1e";
  return (
    <svg
      aria-hidden="true"
      width={ENVELOPE_WIDTH}
      height={ENVELOPE_HEIGHT}
      viewBox="0 0 22 17"
      style={{ display: "block", overflow: "visible" }}
    >
      <rect
        x={0.75}
        y={0.75}
        width={20.5}
        height={15.5}
        rx={3.5}
        fill="#ffffff"
        stroke={light ? "rgba(0,0,0,0.22)" : "rgba(0,0,0,0.35)"}
        strokeWidth={1}
      />
      <path
        d="M2.5 3.2L11 9.6L19.5 3.2"
        fill="none"
        stroke={stroke}
        strokeWidth={1.35}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M2.8 14L8.2 9.4M19.2 14L13.8 9.4"
        fill="none"
        stroke={stroke}
        strokeOpacity={0.32}
        strokeWidth={1}
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ConstellaEnvelopes({
  placements,
  openedVendor,
  edge,
  dragging,
  light,
  reduceMotion,
  onClickEnvelope,
}: {
  placements: readonly ConstellaEnvelopePlacement[];
  openedVendor: string | null;
  edge: HUDEdge;
  dragging: boolean;
  light: boolean;
  reduceMotion: boolean;
  onClickEnvelope: (vendorKey: string) => void;
}) {
  const expiry = useEnvelopeExpiry(placements, openedVendor);
  if (dragging) return null;
  const transition = {
    duration: reduceMotion ? 0 : HUD_METRICS.duration,
    ease: HUD_METRICS.ease,
  };
  return (
    <AnimatePresence initial={false}>
      {placements.map(({ vendorKey, count, rect }) => {
        const key = envelopeExpiryKey({ vendorKey, count });
        if (expiry.gone.has(key)) return null;
        const active = openedVendor === vendorKey;
        if (expiry.shattering.has(key))
          return (
            <EnvelopeShards
              key={`${vendorKey}-shards`}
              rect={rect}
              edge={edge}
              reduceMotion={reduceMotion}
              glyph={<WhiteEnvelopeGlyph light={light} />}
              onDone={() => expiry.finish(key)}
            />
          );
        return (
          <motion.button
            key={vendorKey}
            type="button"
            className="hud-envelope"
            data-envelope-vendor={vendorKey}
            aria-label={`${vendorKey} 有 ${count} 条新消息，点击查看`}
            aria-expanded={active}
            tabIndex={-1}
            onFocus={(event) => event.currentTarget.blur()}
            onPointerEnter={(event) => {
              // Hovering an envelope must never open it or trigger a row capsule.
              event.stopPropagation();
              expiry.pause(key);
            }}
            onPointerLeave={() => expiry.resume(key, active)}
            onClick={(event) => {
              event.stopPropagation();
              onClickEnvelope(vendorKey);
            }}
            initial={
              reduceMotion
                ? false
                : {
                    left: rect.x,
                    top: rect.y,
                    opacity: 0,
                    scale: 0.6,
                  }
            }
            animate={{
              left: rect.x,
              top: rect.y,
              opacity: 1,
              scale: active ? 1.06 : 1,
            }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.6 }}
            transition={transition}
            style={{
              position: "absolute",
              width: rect.width,
              height: rect.height,
              zIndex: 4,
              border: 0,
              padding: 0,
              background: "transparent",
              cursor: "pointer",
              userSelect: "none",
              filter: active
                ? "drop-shadow(0 0 0.5px #0a84ff) drop-shadow(0 2px 6px rgba(0,0,0,0.34))"
                : "drop-shadow(0 2px 5px rgba(0,0,0,0.28))",
            }}
          >
            <WhiteEnvelopeGlyph light={light} />
            {count > 1 && (
              <span
                aria-hidden="true"
                className="hud-envelope-badge"
                style={{
                  position: "absolute",
                  right: -5,
                  top: -5,
                  minWidth: 13,
                  height: 13,
                  padding: "0 3px",
                  borderRadius: 999,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 9,
                  fontWeight: 700,
                  lineHeight: 1,
                  fontVariantNumeric: "tabular-nums",
                  background: "#1c1c1e",
                  color: "#ffffff",
                  boxShadow: "0 0 0 1px rgba(255,255,255,0.85)",
                }}
              >
                {count > 99 ? "99+" : count}
              </span>
            )}
          </motion.button>
        );
      })}
    </AnimatePresence>
  );
}

export function ConstellaEnvelopePanel({
  items,
  selectedId,
  snapshot,
  light,
  botLogos,
  onSelect,
  onDismiss,
  onClearAll,
  onClose,
  onStats,
  handoff,
}: {
  items: readonly TailItem[];
  selectedId: string | null;
  snapshot: Snapshot;
  light: boolean;
  botLogos: boolean;
  onSelect: (id: string) => void;
  onDismiss: (id: string) => void;
  onClearAll: () => void;
  onClose: () => void;
  onStats?: () => void;
  handoff: (callback?: () => void) => void;
}) {
  const ground = useGround(light);
  const colors = hudPalette(ground);
  const current = items.find((item) => item.id === selectedId) ?? items[0];
  if (!current) return null;

  return (
    <div
      className="hud-constella-envelope-panel"
      style={{ display: "grid", gap: 8, color: colors.text }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          paddingBottom: 6,
          boxShadow: `inset 0 -1px 0 ${colors.divider}`,
        }}
      >
        <strong style={{ fontSize: 12, fontWeight: 600 }}>
          新消息 ({items.length})
        </strong>
        <span style={{ flex: 1 }} />
        <button
          type="button"
          onClick={onClearAll}
          style={{
            border: 0,
            background: "transparent",
            color: colors.secondary,
            fontSize: 11,
            cursor: "pointer",
            padding: "2px 6px",
            borderRadius: 6,
          }}
        >
          全部清除
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭消息"
          style={{
            border: 0,
            background: colors.card,
            color: colors.text,
            width: 22,
            height: 22,
            borderRadius: 6,
            display: "inline-grid",
            placeItems: "center",
            cursor: "pointer",
          }}
        >
          <X size={12} aria-hidden="true" />
        </button>
      </div>
      <NewsContent
        event={current.event}
        snapshot={snapshot}
        dismiss={() => onDismiss(current.id)}
        onStats={onStats}
        handoff={handoff}
        light={light}
        botLogos={botLogos}
      />
      {items.length > 1 && (
        <MessageRows
          items={[...items]}
          currentID={current.id}
          select={onSelect}
          drop={onDismiss}
          light={light}
        />
      )}
    </div>
  );
}

// Layer 3 (Click Detail Panel): header + Back button, quota windows with reset
// countdown + full-value estimate, 24h/14d token histogram, and plan value card.
import { ArrowLeft, RefreshCw } from "lucide-react";
import type { Snapshot } from "@agent-hud/protocol";
import type { ConstellaHudAgent } from "../constella-hud-data";
import { isConstellaUnavailableStatus } from "../constella-hud-logic";
import { useGround } from "../ground";
import { HUDArtwork } from "../HUDArtwork";
import { hudPalette } from "../tokens";
import { ConstellaPlanValueCard } from "./ConstellaPlanValueCard";
import { ConstellaQuotaList } from "./ConstellaQuotaList";
import { ConstellaTokenHistogram } from "./ConstellaTokenHistogram";

export function ConstellaDetailPanel({
  agent,
  snapshot,
  light,
  active,
  onClose,
  onRefresh,
  maxHeight,
}: {
  agent: ConstellaHudAgent;
  snapshot: Snapshot;
  light: boolean;
  active: boolean;
  onClose: () => void;
  onRefresh?: () => void;
  maxHeight?: number;
}) {
  const ground = useGround(light);
  const colors = hudPalette(ground);
  const now = Date.now();
  const isOpenCodeFree =
    agent.id === "opencode" &&
    !agent.windows.length &&
    !isConstellaUnavailableStatus(agent.status);

  return (
    <div
      className="hud-constella-detail-panel"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 10,
        maxHeight,
        color: colors.text,
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "2px 2px 6px",
          boxShadow: `inset 0 -1px 0 ${colors.divider}`,
        }}
      >
        <button
          type="button"
          className="hud-constella-back"
          onClick={onClose}
          aria-label="返回"
          style={{
            border: 0,
            background: colors.card,
            color: colors.text,
            borderRadius: 8,
            padding: "4px 8px",
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            fontSize: 11,
            fontWeight: 500,
            cursor: "pointer",
          }}
        >
          <ArrowLeft size={12} aria-hidden="true" />
          <span>返回</span>
        </button>
        <HUDArtwork source={agent.iconKey} size={18} light={light} />
        <strong
          style={{
            fontSize: 13,
            fontWeight: 600,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {agent.name}
        </strong>
        {isOpenCodeFree && (
          <span
            style={{
              fontSize: 10,
              fontWeight: 600,
              padding: "1px 6px",
              borderRadius: 999,
              background: colors.card,
              color: colors.okText,
            }}
          >
            免费
          </span>
        )}
        <span style={{ flex: 1 }} />
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            aria-label="刷新额度"
            title="刷新"
            style={{
              border: 0,
              background: "transparent",
              color: colors.secondary,
              borderRadius: 6,
              width: 24,
              height: 24,
              display: "inline-grid",
              placeItems: "center",
              cursor: "pointer",
            }}
          >
            <RefreshCw size={12} aria-hidden="true" />
          </button>
        )}
      </header>

      <div
        className="hud-bare-scroll"
        style={{
          overflowX: "hidden",
          overflowY: "auto",
          minHeight: 0,
          scrollbarWidth: "none",
          display: "grid",
          gap: 10,
        }}
      >
        <ConstellaQuotaList agent={agent} now={now} light={light} />
        <ConstellaTokenHistogram
          agent={agent}
          snapshot={snapshot}
          now={now}
          light={light}
          active={active}
        />
        <ConstellaPlanValueCard planValue={agent.planValue} light={light} />
      </div>

      <footer
        style={{
          fontSize: 10,
          color: colors.tertiary,
          textAlign: "right",
          paddingRight: 2,
        }}
      >
        按 Esc 或再次点击收起
      </footer>
    </div>
  );
}

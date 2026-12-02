// Classic Notch mode hover overview for Constella: lists all installed AIs and
// ALL their quota windows (never token usage). Clicking any AI opens its detail panel.
import { ChevronRight } from "lucide-react";
import { useFormat } from "@agent-hud/ui/format-context";
import type { ConstellaHudAgent } from "../constella-hud-data";
import { buildConstellaHoverContent } from "../constella-hover-logic";
import { useGround, useMarkLevelText } from "../ground";
import { HUDArtwork } from "../HUDArtwork";
import { hudPalette } from "../tokens";

export function ConstellaNotchOverview({
  agents,
  light,
  onSelectAgent,
  maxHeight,
}: {
  agents: readonly ConstellaHudAgent[];
  light: boolean;
  onSelectAgent: (iconKey: string) => void;
  maxHeight?: number;
}) {
  const ground = useGround(light);
  const colors = hudPalette(ground);
  const levelColor = useMarkLevelText(light);
  const { language, quotaDisplay } = useFormat();
  const now = Date.now();

  return (
    <div
      className="hud-constella-notch-overview hud-bare-scroll"
      style={{
        display: "grid",
        gap: 6,
        maxHeight,
        overflowY: "auto",
        scrollbarWidth: "none",
        color: colors.text,
      }}
    >
      {agents.map((agent) => {
        const content = buildConstellaHoverContent(
          agent,
          now,
          language,
          quotaDisplay,
        );
        return (
          <button
            key={agent.id}
            type="button"
            onClick={() => onSelectAgent(agent.iconKey)}
            style={{
              border: 0,
              textAlign: "left",
              width: "100%",
              padding: "8px 10px",
              borderRadius: 10,
              background: colors.card,
              boxShadow: `inset 0 0 0 1px ${colors.divider}`,
              color: "inherit",
              cursor: "pointer",
              display: "grid",
              gap: 4,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <HUDArtwork source={agent.iconKey} size={16} light={light} />
              <strong style={{ fontSize: 12, fontWeight: 600 }}>
                {agent.name}
              </strong>
              {content.statusText && content.groups.length > 0 && (
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 600,
                    padding: "1px 6px",
                    borderRadius: 999,
                    background: colors.track,
                    color: colors.okText,
                  }}
                >
                  {content.statusText}
                </span>
              )}
              <span style={{ flex: 1 }} />
              <ChevronRight
                size={13}
                style={{ color: colors.tertiary, flexShrink: 0 }}
                aria-hidden="true"
              />
            </div>
            {content.groups.length > 0 ? (
              <div style={{ display: "grid", gap: 3, paddingLeft: 24 }}>
                {content.groups.map((group) => (
                  <div
                    key={group.id}
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      alignItems: "baseline",
                      gap: "4px 12px",
                      fontSize: 11,
                    }}
                  >
                    {group.title && (
                      <span
                        style={{
                          minWidth: 62,
                          color: colors.secondary,
                          fontWeight: 500,
                        }}
                      >
                        {group.title}
                      </span>
                    )}
                    {group.items.map((item) => (
                      <span
                        key={item.id}
                        style={{ display: "inline-flex", gap: 4 }}
                      >
                        <span style={{ color: colors.secondary }}>
                          {item.label}
                        </span>
                        <strong
                          style={{
                            fontWeight: 600,
                            fontVariantNumeric: "tabular-nums",
                            color: item.missing
                              ? colors.tertiary
                              : levelColor(item.level),
                          }}
                        >
                          {item.value}
                        </strong>
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            ) : (
              <div
                style={{
                  paddingLeft: 24,
                  fontSize: 11,
                  color: colors.secondary,
                }}
              >
                {content.statusText ?? "暂无额度数据"}
              </div>
            )}
          </button>
        );
      })}
    </div>
  );
}

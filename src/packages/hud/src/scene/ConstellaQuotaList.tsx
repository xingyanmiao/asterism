// Quota windows, balances, or status section inside the Constella detail panel.
import { useId, useMemo, useState } from "react";
import {
  quotaPercent,
  quotaPercentLabel,
  systemTimeZone,
} from "@agent-hud/ui/format";
import { useFormat } from "@agent-hud/ui/format-context";
import { balanceText } from "../balance-rows";
import type {
  ConstellaHudAgent,
  ConstellaQuotaWindow,
} from "../constella-hud-data";
import { formatConstellaReset } from "../constella-detail-logic";
import { formatQuotaFullValue } from "../constella-value-format";
import {
  constellaBalanceLevel,
  constellaGroupShortTitle,
  constellaWindowLevel,
  constellaWindowShortLabel,
  isConstellaUnavailableStatus,
} from "../constella-hud-logic";
import { useGround } from "../ground";
import { hudPalette, levelFill, levelText, type Level } from "../tokens";

function toBarLevel(level: ReturnType<typeof constellaWindowLevel>): Level {
  return level === "critical" || level === "warning" ? level : "ok";
}

function groupWindows(windows: readonly ConstellaQuotaWindow[]) {
  if (!windows.some((w) => Boolean(w.group?.trim()))) {
    return [{ id: "default", title: null as string | null, rows: windows }];
  }
  const map = new Map<string, ConstellaQuotaWindow[]>();
  for (const w of windows) {
    const key = w.group?.trim() || "其他";
    const list = map.get(key) ?? [];
    list.push(w);
    map.set(key, list);
  }
  const keys = [...map.keys()].sort((a, b) => {
    const rank = (name: string) =>
      /^gemini\b/i.test(name) ? 0 : /claude/i.test(name) ? 1 : 2;
    return rank(a) - rank(b);
  });
  return keys.map((key) => ({
    id: key,
    title: constellaGroupShortTitle(key),
    rows: map.get(key)!,
  }));
}

export function ConstellaQuotaList({
  agent,
  now,
  light,
}: {
  agent: ConstellaHudAgent;
  now: number;
  light: boolean;
}) {
  const ground = useGround(light);
  const colors = hudPalette(ground);
  const { language, quotaDisplay } = useFormat();
  const timeZone = systemTimeZone();
  const tooltipPrefix = useId();
  const [hoveredEstimate, setHoveredEstimate] = useState<string | null>(null);
  const groups = useMemo(() => groupWindows(agent.windows), [agent.windows]);
  const fullBalance = balanceText(agent.balances, language, false);
  const isOpenCodeFree =
    agent.id === "opencode" &&
    !agent.windows.length &&
    !isConstellaUnavailableStatus(agent.status);

  return (
    <section
      style={{
        display: "grid",
        gap: 8,
        padding: "10px 12px",
        borderRadius: 12,
        background: colors.card,
        boxShadow: `inset 0 0 0 1px ${colors.divider}`,
      }}
    >
      {agent.windows.length > 0 ? (
        groups.map((group) => (
          <div key={group.id} style={{ display: "grid", gap: 6 }}>
            {group.title && (
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: colors.secondary,
                }}
              >
                {group.title}
              </div>
            )}
            {group.rows.map((row, index) => {
              const level = constellaWindowLevel(row);
              const known =
                row.usedPercent != null &&
                Number.isFinite(row.usedPercent) &&
                level !== "stale";
              const pct = quotaPercent(row.usedPercent, quotaDisplay) ?? 0;
              const valueText =
                row.usedPercent == null
                  ? "—"
                  : quotaPercentLabel(row.usedPercent, quotaDisplay);
              const barColor = known
                ? levelFill(toBarLevel(level), ground)
                : colors.tertiary;
              const txtColor = known
                ? levelText(toBarLevel(level), ground)
                : colors.secondary;
              const rowKey = row.id || `${group.id}-${index}`;
              const reset = formatConstellaReset(row.resetAt, now, timeZone);
              const estimate = formatQuotaFullValue(row, language);
              const estimateHovered = hoveredEstimate === rowKey;
              const tooltipId = `${tooltipPrefix}-${rowKey}`;
              return (
                <div key={rowKey} style={{ display: "grid", gap: 3 }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      fontSize: 12,
                    }}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: "50%",
                        flexShrink: 0,
                        background: barColor,
                      }}
                    />
                    <span style={{ fontWeight: 600, color: colors.text }}>
                      {constellaWindowShortLabel(row)}
                    </span>
                    <span
                      className="hud-constella-quota-track"
                      style={{
                        flex: 1,
                        height: 5,
                        borderRadius: 999,
                        background: colors.track,
                        overflow: "hidden",
                      }}
                    >
                      <span
                        className="hud-constella-quota-fill"
                        style={{
                          display: "block",
                          height: "100%",
                          width: `${Math.max(0, Math.min(100, pct))}%`,
                          borderRadius: 999,
                          background: barColor,
                        }}
                      />
                    </span>
                    <strong
                      style={{
                        minWidth: 38,
                        textAlign: "right",
                        fontVariantNumeric: "tabular-nums",
                        color: txtColor,
                      }}
                    >
                      {valueText}
                    </strong>
                  </div>
                  <div
                    style={{
                      fontSize: 11,
                      color: colors.secondary,
                      paddingLeft: 15,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {reset.text}
                  </div>
                  {estimate && (
                    <div
                      className="hud-constella-quota-estimate"
                      data-quality={estimate.quality}
                      style={{
                        position: "relative",
                        paddingLeft: 15,
                        fontSize: 10.5,
                        lineHeight: 1.4,
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      <span
                        tabIndex={0}
                        aria-describedby={
                          estimateHovered ? tooltipId : undefined
                        }
                        onPointerEnter={() => setHoveredEstimate(rowKey)}
                        onPointerLeave={() =>
                          setHoveredEstimate((prev) =>
                            prev === rowKey ? null : prev,
                          )
                        }
                        onFocus={() => setHoveredEstimate(rowKey)}
                        onBlur={() =>
                          setHoveredEstimate((prev) =>
                            prev === rowKey ? null : prev,
                          )
                        }
                        style={{
                          display: "inline-block",
                          cursor: "help",
                          color: estimate.muted
                            ? colors.tertiary
                            : colors.secondary,
                          borderBottom: `1px dotted ${
                            estimate.muted ? colors.tertiary : colors.secondary
                          }`,
                        }}
                      >
                        {estimate.text}
                      </span>
                      {estimateHovered && (
                        <div
                          id={tooltipId}
                          role="tooltip"
                          style={{
                            position: "absolute",
                            top: "calc(100% + 4px)",
                            left: 15,
                            right: 0,
                            zIndex: 6,
                            pointerEvents: "none",
                            padding: "5px 8px",
                            borderRadius: 6,
                            fontSize: 10,
                            lineHeight: 1.45,
                            fontVariantNumeric: "tabular-nums",
                            background: light ? "#1c1c1e" : "#f5f5f7",
                            color: light ? "#ffffff" : "#1c1c1e",
                            boxShadow: "0 4px 12px rgba(0,0,0,0.22)",
                          }}
                        >
                          {estimate.tooltip}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))
      ) : fullBalance ? (
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            justifyContent: "space-between",
            fontSize: 12,
          }}
        >
          <span style={{ color: colors.secondary }}>账户余额</span>
          <strong
            style={{
              fontSize: 14,
              fontVariantNumeric: "tabular-nums",
              color: levelText(
                toBarLevel(constellaBalanceLevel(agent.balances)),
                ground,
              ),
            }}
          >
            {fullBalance}
          </strong>
        </div>
      ) : (
        <div style={{ fontSize: 12, color: colors.secondary }}>
          {isOpenCodeFree
            ? "免费模型 · 无 5 小时 / 每周额度限制"
            : agent.status || "暂无额度数据"}
        </div>
      )}
    </section>
  );
}

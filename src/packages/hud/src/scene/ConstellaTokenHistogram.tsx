// Token usage histogram (24h / 14d switchable) + official API list-price estimate.
// Shown ONLY inside the click-opened Constella detail panel.
import { useMemo, useState } from "react";
import { motion, useReducedMotionConfig } from "motion/react";
import type { Snapshot, StatisticsResponse } from "@agent-hud/protocol";
import {
  numberFormat,
  systemTimeZone,
  tokensShort,
  locale as intlLocale,
} from "@agent-hud/ui/format";
import { useFormat } from "@agent-hud/ui/format-context";
import type { ConstellaHudAgent } from "../constella-hud-data";
import {
  buildConstellaTokenSeries,
  type ConstellaTokenRange,
} from "../constella-detail-logic";
import {
  apiListCostFromRecent,
  formatApiListPriceText,
} from "../constella-pricing";
import { useGround } from "../ground";
import { HUD_METRICS, sourcesForMark } from "../model";
import { usePanelQuery } from "../PanelContext";
import { recentUsage } from "../recent-usage";
import { hexAlpha, hudPalette } from "../tokens";

const RANGES: readonly { id: ConstellaTokenRange; label: string }[] = [
  { id: "24h", label: "24 小时" },
  { id: "14d", label: "14 天" },
];

export function ConstellaTokenHistogram({
  agent,
  snapshot,
  now,
  light,
  active,
}: {
  agent: ConstellaHudAgent;
  snapshot: Snapshot;
  now: number;
  light: boolean;
  active: boolean;
}) {
  const [range, setRange] = useState<ConstellaTokenRange>("24h");
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const { language } = useFormat();
  const ground = useGround(light);
  const colors = hudPalette(ground);
  const still = Boolean(useReducedMotionConfig());
  const timeZone = systemTimeZone();

  const series = useMemo(
    () =>
      buildConstellaTokenSeries(
        range === "24h" ? agent.tokenUsage.hourly : agent.tokenUsage.daily,
        range,
        now,
        timeZone,
      ),
    [agent.tokenUsage.hourly, agent.tokenUsage.daily, range, now, timeZone],
  );

  // Query Core's pricing-aware statistics for this AI & range to compute official API list-price cost.
  const providers = useMemo(() => {
    const matched = sourcesForMark(snapshot, agent.iconKey);
    if (matched.length) return matched;
    return agent.id === "grok-bot" ? ["grok-bot", "grok-cli"] : [agent.id];
  }, [snapshot, agent.iconKey, agent.id]);

  const toMs = Math.ceil(now / 900_000) * 900_000;
  const durationMs = range === "24h" ? 86_400_000 : 14 * 86_400_000;
  const statsQuery = usePanelQuery<StatisticsResponse>(
    "statistics",
    {
      from: new Date(toMs - durationMs).toISOString(),
      to: new Date(toMs).toISOString(),
      bucketMinutes: range === "24h" ? 60 : 1440,
      timeZone,
      tokenKinds: ["input", "output", "cacheRead", "cacheWrite", "reasoning"],
      providers,
    },
    snapshot.statisticsRevision,
    active && series.hasData,
  );

  const apiPriceText = useMemo(() => {
    const queryCost = statsQuery.data?.totals.cost;
    const fromQuery = formatApiListPriceText(queryCost, language);
    if (fromQuery) return fromQuery;
    if (range === "24h") {
      return formatApiListPriceText(
        apiListCostFromRecent(recentUsage(snapshot, agent.iconKey)),
        language,
      );
    }
    return null;
  }, [statsQuery.data?.totals.cost, range, snapshot, agent.iconKey, language]);

  const hoveredBar =
    hoveredIndex != null ? (series.bars[hoveredIndex] ?? null) : null;
  const classic = light ? "#0a84ff" : "#5ac8fa";
  const barFill = ground.skin === "crayon" ? colors.ok : classic;
  const countFormat = numberFormat(intlLocale(language));

  return (
    <section
      className="hud-constella-token-section"
      style={{
        display: "grid",
        gap: 8,
        padding: "10px 12px",
        borderRadius: 12,
        background: colors.card,
        boxShadow: `inset 0 0 0 1px ${colors.divider}`,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          minHeight: 22,
        }}
      >
        <strong style={{ fontSize: 12, fontWeight: 600, color: colors.text }}>
          Token 用量
        </strong>
        <div
          role="group"
          aria-label="时间范围"
          style={{
            display: "inline-flex",
            padding: 2,
            borderRadius: 7,
            background: colors.track,
            gap: 2,
          }}
        >
          {RANGES.map((item) => {
            const selected = range === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  setRange(item.id);
                  setHoveredIndex(null);
                }}
                style={{
                  border: 0,
                  padding: "2px 7px",
                  borderRadius: 5,
                  fontSize: 10,
                  fontWeight: 600,
                  cursor: "pointer",
                  background: selected ? colors.selected : "transparent",
                  color: selected ? colors.text : colors.secondary,
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>
        <span style={{ flex: 1 }} />
        <span
          style={{
            fontSize: 11,
            fontWeight: 600,
            fontVariantNumeric: "tabular-nums",
            color: series.hasData ? colors.text : colors.tertiary,
          }}
        >
          {series.hasData ? tokensShort(series.total) : "0"}
        </span>
      </div>

      {apiPriceText && (
        <div
          className="hud-constella-api-price"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: 11,
            padding: "4px 8px",
            borderRadius: 7,
            background: hexAlpha(colors.accent, light ? 0.08 : 0.14),
            color: colors.text,
            fontVariantNumeric: "tabular-nums",
          }}
        >
          <span style={{ color: colors.secondary }}>官方 API 标价折算</span>
          <strong style={{ fontWeight: 600 }}>{apiPriceText}</strong>
        </div>
      )}

      <div
        className="hud-constella-histogram"
        onPointerLeave={() => setHoveredIndex(null)}
        style={{
          position: "relative",
          height: 64,
          display: "flex",
          alignItems: "flex-end",
          gap: range === "24h" ? 2 : 4,
          paddingTop: 14,
          boxShadow: `inset 0 -1px 0 ${colors.divider}`,
        }}
      >
        {series.hasData ? (
          series.bars.map((bar, index) => {
            const isHovered = hoveredIndex === index;
            const barHeight =
              bar.tokens > 0
                ? `${Math.max(8, Math.round(bar.ratio * 100))}%`
                : "2px";
            return (
              <div
                key={bar.at}
                onPointerEnter={() => setHoveredIndex(index)}
                style={{
                  position: "relative",
                  flex: "1 1 0",
                  minWidth: 0,
                  height: "100%",
                  display: "flex",
                  alignItems: "flex-end",
                  borderRadius: 3,
                  background: isHovered
                    ? hexAlpha(colors.text, 0.07)
                    : "transparent",
                }}
              >
                <motion.div
                  initial={still ? false : { scaleY: 0 }}
                  animate={{ scaleY: 1 }}
                  transition={{
                    duration: still ? 0 : HUD_METRICS.duration,
                    ease: HUD_METRICS.ease,
                  }}
                  style={{
                    width: "100%",
                    height: barHeight,
                    transformOrigin: "bottom",
                    borderRadius: "3px 3px 1px 1px",
                    background:
                      bar.tokens > 0
                        ? isHovered
                          ? colors.accent
                          : barFill
                        : colors.track,
                    opacity:
                      hoveredIndex != null && !isHovered && bar.tokens > 0
                        ? 0.45
                        : 1,
                  }}
                />
              </div>
            );
          })
        ) : (
          <div
            style={{
              width: "100%",
              height: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 11,
              color: colors.secondary,
            }}
          >
            {series.emptyText}
          </div>
        )}

        {hoveredBar && (
          <div
            role="tooltip"
            style={{
              position: "absolute",
              top: 0,
              left: "50%",
              transform: "translateX(-50%)",
              pointerEvents: "none",
              padding: "3px 8px",
              borderRadius: 6,
              fontSize: 10,
              fontVariantNumeric: "tabular-nums",
              whiteSpace: "nowrap",
              background: light ? "#1c1c1e" : "#f5f5f7",
              color: light ? "#ffffff" : "#1c1c1e",
              boxShadow: "0 4px 12px rgba(0,0,0,0.22)",
              zIndex: 3,
            }}
          >
            {hoveredBar.rangeLabel} · {countFormat.format(hoveredBar.tokens)}{" "}
            tokens
          </div>
        )}
      </div>

      {agent.stats &&
        (agent.stats.sessions != null ||
          agent.stats.messages != null ||
          agent.stats.tokens != null) && (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 10,
              fontSize: 10,
              color: colors.secondary,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {agent.stats.sessions != null && (
              <span>本机会话 {countFormat.format(agent.stats.sessions)}</span>
            )}
            {agent.stats.messages != null && (
              <span>消息 {countFormat.format(agent.stats.messages)}</span>
            )}
            {agent.stats.tokens != null && (
              <span>累计 {tokensShort(agent.stats.tokens)} tokens</span>
            )}
          </div>
        )}
    </section>
  );
}

// Pure Constella hover capsule content builder (all quota windows, never token usage).
// Zero DOM/React imports.
import {
  quotaPercentLabel,
  type Language,
  type QuotaDisplay,
} from "@agent-hud/ui/format";
import { balanceText } from "./balance-rows.ts";
import type {
  ConstellaHudAgent,
  ConstellaHudAgentId,
  ConstellaQuotaWindow,
} from "./constella-hud-data.ts";
import {
  constellaBalanceLevel,
  constellaGroupShortTitle,
  constellaWindowLevel,
  constellaWindowShortLabel,
  FIVE_HOURS_SEC,
  isConstellaUnavailableStatus,
  ONE_WEEK_SEC,
  type ConstellaLevel,
} from "./constella-hud-logic.ts";
import { resetPassed } from "./held-reading.ts";

export interface ConstellaHoverItem {
  id: string;
  label: string;
  value: string;
  level: ConstellaLevel;
  missing?: boolean;
}

export interface ConstellaHoverGroup {
  id: string;
  title?: string;
  items: ConstellaHoverItem[];
}

export interface ConstellaHoverContent {
  agentId: ConstellaHudAgentId;
  agentName: string;
  groups: ConstellaHoverGroup[];
  statusText: string | null;
}

function windowSortRank(w: ConstellaQuotaWindow): number {
  const label = constellaWindowShortLabel(w);
  if (w.windowDurationSeconds === FIVE_HOURS_SEC && label === "5h") return 0;
  if (w.windowDurationSeconds === ONE_WEEK_SEC && label === "Weekly") return 1;
  if (w.windowDurationSeconds != null && w.windowDurationSeconds > 0) {
    return 10 + w.windowDurationSeconds;
  }
  return 1_000_000_000;
}

function toHoverItem(
  w: ConstellaQuotaWindow,
  index: number,
  now: number,
  display?: QuotaDisplay,
): ConstellaHoverItem {
  const label = constellaWindowShortLabel(w);
  const hasValue =
    w.usedPercent != null &&
    Number.isFinite(w.usedPercent) &&
    !resetPassed(w, now);
  return {
    id: w.id || `${label}-${index}`,
    label,
    value: hasValue ? quotaPercentLabel(w.usedPercent!, display) : "—",
    level: hasValue ? constellaWindowLevel(w) : "stale",
    missing: !hasValue,
  };
}

function ensureHeadlineSlots(
  windows: readonly ConstellaQuotaWindow[],
  now: number,
  display?: QuotaDisplay,
): ConstellaHoverItem[] {
  const sorted = [...windows].sort(
    (a, b) => windowSortRank(a) - windowSortRank(b),
  );
  const items = sorted.map((w, i) => toHoverItem(w, i, now, display));
  const has5h = sorted.some((w) => constellaWindowShortLabel(w) === "5h");
  const hasWeekly = sorted.some(
    (w) => constellaWindowShortLabel(w) === "Weekly",
  );
  if (!has5h) {
    items.unshift({
      id: "missing-5h",
      label: "5h",
      value: "—",
      level: "stale",
      missing: true,
    });
  }
  if (!hasWeekly) {
    items.splice(Math.min(1, items.length), 0, {
      id: "missing-weekly",
      label: "Weekly",
      value: "—",
      level: "stale",
      missing: true,
    });
  }
  return items;
}

/** Build hover capsule content listing ALL quota windows (never token usage). */
export function buildConstellaHoverContent(
  agent: ConstellaHudAgent,
  now = Date.now(),
  language: Language = "zh-Hans",
  display?: QuotaDisplay,
): ConstellaHoverContent {
  const base = { agentId: agent.id, agentName: agent.name };
  if (agent.windows.length > 0) {
    if (agent.windows.some((w) => Boolean(w.group?.trim()))) {
      const grouped = new Map<string, ConstellaQuotaWindow[]>();
      for (const w of agent.windows) {
        const key = w.group?.trim() || "其他";
        const list = grouped.get(key) ?? [];
        list.push(w);
        grouped.set(key, list);
      }
      const order = [...grouped.keys()].sort((a, b) => {
        const rank = (name: string) =>
          /^gemini\b/i.test(name) ? 0 : /claude/i.test(name) ? 1 : 2;
        return rank(a) - rank(b);
      });
      return {
        ...base,
        groups: order.map((key) => ({
          id: key,
          title: constellaGroupShortTitle(key),
          items: ensureHeadlineSlots(grouped.get(key)!, now, display),
        })),
        statusText: null,
      };
    }
    const items = ensureHeadlineSlots(agent.windows, now, display);
    if (agent.balances.length > 0) {
      const bal = balanceText(agent.balances, language, false);
      if (bal) {
        items.push({
          id: "balance",
          label: "余额",
          value: bal,
          level: constellaBalanceLevel(agent.balances),
        });
      }
    }
    return { ...base, groups: [{ id: "default", items }], statusText: null };
  }
  if (agent.balances.length > 0) {
    const bal = balanceText(agent.balances, language, false) ?? "—";
    return {
      ...base,
      groups: [
        {
          id: "balance",
          items: [
            {
              id: "balance",
              label: "余额",
              value: bal,
              level: constellaBalanceLevel(agent.balances),
            },
          ],
        },
      ],
      statusText: null,
    };
  }
  if (agent.id === "opencode" && !isConstellaUnavailableStatus(agent.status)) {
    return {
      ...base,
      groups: [
        {
          id: "default",
          items: [
            {
              id: "missing-5h",
              label: "5h",
              value: "—",
              level: "stale",
              missing: true,
            },
            {
              id: "missing-weekly",
              label: "Weekly",
              value: "—",
              level: "stale",
              missing: true,
            },
          ],
        },
      ],
      statusText: "免费",
    };
  }
  return {
    ...base,
    groups: [],
    statusText: agent.status.trim() || "暂无额度数据",
  };
}

/** Plain-text summary of the hover capsule (for a11y, sizing, and tests). */
export function formatConstellaHoverText(
  content: ConstellaHoverContent,
): string {
  if (!content.groups.length) return content.statusText ?? "暂无额度数据";
  const rows = content.groups.map((group) => {
    const body = group.items
      .map((item) => `${item.label} ${item.value}`)
      .join("  ");
    return group.title ? `${group.title}: ${body}` : body;
  });
  if (content.statusText) rows.unshift(content.statusText);
  return rows.join(" / ");
}

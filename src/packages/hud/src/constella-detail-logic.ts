// Pure Constella HUD detail logic: reset countdowns, 24h/14d token histograms,
// and adapter from ConstellaHudAgent[] to HUDVendor[]. Zero DOM/React imports.
import type { Quota, Snapshot } from "@agent-hud/protocol";
import {
  tokensShort,
  type Language,
  type QuotaDisplay,
} from "@agent-hud/ui/format";
import { agentArtworkKey } from "./agent-artwork.ts";
import { balanceText } from "./balance-rows.ts";
import type {
  ConstellaHudAgent,
  ConstellaHudAgentId,
  ConstellaQuotaWindow,
  ConstellaTokenBucket,
} from "./constella-hud-data.ts";
import {
  constellaSummaryReading,
  FIVE_HOURS_SEC,
  ONE_WEEK_SEC,
} from "./constella-hud-logic.ts";
import type { HUDVendor } from "./model.ts";

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export interface ConstellaResetCopy {
  countdown: string | null;
  exactTime: string | null;
  text: string;
  passed: boolean;
}

export type ConstellaTokenRange = "24h" | "14d";

export interface ConstellaHistogramBar {
  at: number;
  endAt: number;
  tokens: number;
  ratio: number;
  rangeLabel: string;
  valueLabel: string;
}

export interface ConstellaTokenSeries {
  range: ConstellaTokenRange;
  bars: ConstellaHistogramBar[];
  total: number;
  peak: number;
  hasData: boolean;
  emptyText: string;
}

function datePartsInZone(ms: number, timeZone?: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    ...(timeZone ? { timeZone } : {}),
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  })
    .formatToParts(ms)
    .reduce<Record<string, number>>((acc, p) => {
      if (p.type !== "literal") acc[p.type] = Number(p.value);
      return acc;
    }, {});
  return {
    year: parts.year ?? 1970,
    month: parts.month ?? 1,
    day: parts.day ?? 1,
    hour: parts.hour ?? 0,
    minute: parts.minute ?? 0,
    dayKey: Math.floor(
      Date.UTC(parts.year ?? 1970, (parts.month ?? 1) - 1, parts.day ?? 1) /
        DAY_MS,
    ),
  };
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** Format countdown + exact reset time in Chinese, e.g. "2 小时 13 分后重置" + "今天 18:30". */
export function formatConstellaReset(
  resetAt: string | null | undefined,
  now = Date.now(),
  timeZone?: string,
): ConstellaResetCopy {
  if (!resetAt) {
    return {
      countdown: null,
      exactTime: null,
      text: "暂无重置时间",
      passed: false,
    };
  }
  const resetMs = Date.parse(resetAt);
  if (!Number.isFinite(resetMs)) {
    return {
      countdown: null,
      exactTime: null,
      text: "暂无重置时间",
      passed: false,
    };
  }
  const target = datePartsInZone(resetMs, timeZone);
  const current = datePartsInZone(now, timeZone);
  const hm = `${pad2(target.hour)}:${pad2(target.minute)}`;
  const dayDiff = target.dayKey - current.dayKey;
  const exactTime =
    dayDiff === 0
      ? `今天 ${hm}`
      : dayDiff === 1
        ? `明天 ${hm}`
        : `${target.month}月${target.day}日 ${hm}`;
  const diffMs = resetMs - now;
  if (diffMs <= 0) {
    return {
      countdown: "即将重置",
      exactTime,
      text: `即将重置 · ${exactTime}`,
      passed: true,
    };
  }
  let countdown: string;
  if (diffMs < 60_000) {
    countdown = "不到 1 分钟后重置";
  } else {
    const totalMinutes = Math.floor(diffMs / 60_000);
    const days = Math.floor(totalMinutes / 1440);
    const hours = Math.floor((totalMinutes % 1440) / 60);
    const minutes = totalMinutes % 60;
    if (days > 0) {
      countdown =
        hours > 0
          ? `${days} 天 ${hours} 小时后重置`
          : minutes > 0
            ? `${days} 天 ${minutes} 分后重置`
            : `${days} 天后重置`;
    } else if (hours > 0) {
      countdown =
        minutes > 0
          ? `${hours} 小时 ${minutes} 分后重置`
          : `${hours} 小时后重置`;
    } else {
      countdown = `${minutes} 分钟后重置`;
    }
  }
  return {
    countdown,
    exactTime,
    text: `${countdown} · ${exactTime}`,
    passed: false,
  };
}

/** Build a dense 24-hour (24 bars) or 14-day (14 bars) histogram series. */
export function buildConstellaTokenSeries(
  buckets: readonly ConstellaTokenBucket[],
  range: ConstellaTokenRange,
  now = Date.now(),
  timeZone?: string,
): ConstellaTokenSeries {
  const width = range === "24h" ? HOUR_MS : DAY_MS;
  const count = range === "24h" ? 24 : 14;
  const latestStart = Math.floor(now / width) * width;
  const start = latestStart - (count - 1) * width;
  const totals = new Array<number>(count).fill(0);
  for (const bucket of buckets) {
    if (!Number.isFinite(bucket.at) || !Number.isFinite(bucket.tokens))
      continue;
    if (bucket.tokens <= 0) continue;
    const index = Math.floor((bucket.at - start) / width);
    if (index >= 0 && index < count) totals[index] += bucket.tokens;
  }
  const total = totals.reduce((sum, value) => sum + value, 0);
  const peak = totals.reduce((max, value) => (value > max ? value : max), 0);
  const bars: ConstellaHistogramBar[] = totals.map((tokens, index) => {
    const at = start + index * width;
    const endAt = at + width;
    const p = datePartsInZone(at, timeZone);
    const e = datePartsInZone(endAt, timeZone);
    const rangeLabel =
      range === "24h"
        ? `${pad2(p.hour)}:00–${pad2(e.hour)}:00`
        : `${p.month}月${p.day}日`;
    return {
      at,
      endAt,
      tokens,
      ratio: peak > 0 ? tokens / peak : 0,
      rangeLabel,
      valueLabel: `${tokensShort(tokens)} tokens`,
    };
  });
  return {
    range,
    bars,
    total,
    peak,
    hasData: total > 0,
    emptyText: "暂无用量记录",
  };
}

/** Convert ConstellaHudAgent[] into HUDVendor[] for strip layout, rings, and glow. */
export function constellaAgentsToVendors(
  agents: readonly ConstellaHudAgent[],
  snapshot: Pick<Snapshot, "sessions" | "approvals">,
  now = Date.now(),
  language: Language = "zh-Hans",
  display?: QuotaDisplay,
): HUDVendor[] {
  return agents.map((agent) => {
    const summary = constellaSummaryReading(agent, now, language, display);
    const key = agent.iconKey || agentArtworkKey(agent.id);
    const sessions = snapshot.sessions.filter(
      (s) => agentArtworkKey(s.source) === key,
    );
    const working = sessions.filter(
      (s) => s.state === "running" || s.state === "waiting",
    ).length;
    const waiting = snapshot.approvals.filter(
      (a) => agentArtworkKey(a.source) === key,
    ).length;
    const balance =
      agent.balances.length > 0
        ? balanceText(agent.balances, language, false)
        : null;
    const balanceShort =
      agent.balances.length > 0
        ? balanceText(agent.balances, language, true)
        : null;
    return {
      key,
      name: agent.name,
      used: summary.used,
      heldUsed: summary.heldUsed,
      level: summary.level,
      working,
      waiting,
      balance,
      balanceShort,
      usage: null,
      constellaLabel: summary.label,
      quotas: agent.windows as Quota[],
      sessions,
    };
  });
}

const KNOWN_IDS: readonly {
  id: ConstellaHudAgentId;
  key: string;
  name: string;
}[] = [
  { id: "claude", key: "claude", name: "Claude" },
  { id: "codex", key: "openai", name: "Codex" },
  { id: "antigravity", key: "antigravity", name: "Neon（Antigravity）" },
  { id: "cursor", key: "cursor", name: "Cursor" },
  { id: "grok-bot", key: "grok-bot", name: "Grok Bot" },
  { id: "deepseek", key: "deepseek", name: "DeepSeek Harness" },
  { id: "opencode", key: "opencode", name: "OpenCode" },
];

/** Fallback projection from Snapshot while constella_hud_data loads on first frame. */
export function snapshotToConstellaAgents(
  snapshot: Pick<Snapshot, "quotas" | "billing" | "providers">,
): ConstellaHudAgent[] {
  const result: ConstellaHudAgent[] = [];
  for (const spec of KNOWN_IDS) {
    const windows = snapshot.quotas.filter(
      (q) => agentArtworkKey(q.vendor) === spec.key,
    ) as ConstellaQuotaWindow[];
    const balances = snapshot.billing
      .filter((b) => agentArtworkKey(b.vendor) === spec.key)
      .map((b) => ({ currency: b.currency, amount: b.amount }));
    const detected = snapshot.providers.some(
      (p) => agentArtworkKey(p.id) === spec.key && p.detected,
    );
    if (!windows.length && !balances.length && !detected) continue;
    const pick = (seconds: number) =>
      windows.find(
        (w) => w.windowDurationSeconds === seconds && w.usedPercent != null,
      ) ?? null;
    result.push({
      id: spec.id,
      name: spec.name,
      iconKey: spec.key,
      status:
        windows.length || balances.length || spec.id === "opencode"
          ? "已安装"
          : "暂无额度数据",
      fiveHour: pick(FIVE_HOURS_SEC),
      weekly: pick(ONE_WEEK_SEC),
      windows,
      balances,
      stats: null,
      tokenUsage: {
        hourly: [],
        daily: [],
        hourlyComplete: false,
        dailyComplete: false,
      },
    });
  }
  return result;
}

// Pure Constella HUD summary reading (max across all windows, balance, free, unavailable).
// Zero DOM/React imports.
import {
  quotaPercentLabel,
  type Language,
  type QuotaDisplay,
} from "@agent-hud/ui/format";
import { balanceText } from "./balance-rows.ts";
import type {
  ConstellaHudAgent,
  ConstellaQuotaWindow,
} from "./constella-hud-data.ts";
import { liveWindow, resetPassed } from "./held-reading.ts";
import type { HUDVendor } from "./model.ts";

export const FIVE_HOURS_SEC = 18_000;
export const ONE_WEEK_SEC = 604_800;

export type ConstellaLevel = HUDVendor["level"];

export interface ConstellaSummaryReading {
  label: string;
  used: number | null;
  heldUsed: number | null;
  level: ConstellaLevel;
  kind: "quota" | "balance" | "free" | "unavailable";
  maxWindow: ConstellaQuotaWindow | null;
}

export function isConstellaUnavailableStatus(status: string): boolean {
  const text = status.trim();
  if (!text) return true;
  return (
    text.includes("未登录") ||
    text.includes("已关闭") ||
    text.includes("失败") ||
    text.includes("暂无") ||
    text.includes("不可用")
  );
}

export function constellaWindowLevel(
  window: Pick<ConstellaQuotaWindow, "usedPercent" | "status">,
): ConstellaLevel {
  if (window.status === "stale") return "stale";
  if (
    window.status === "critical" ||
    window.status === "warning" ||
    window.status === "normal"
  ) {
    return window.status;
  }
  const used = window.usedPercent;
  if (used == null || !Number.isFinite(used)) return "stale";
  if (used >= 90) return "critical";
  if (used >= 70) return "warning";
  return "normal";
}

export function constellaBalanceLevel(
  balances: readonly { amount: number; currency: string }[],
): ConstellaLevel {
  if (!balances.length) return "stale";
  if (balances.some((b) => b.amount <= 0)) return "critical";
  if (balances.some((b) => b.amount < 5)) return "warning";
  return "normal";
}

/** Pick the window with the highest usedPercent across ALL windows (not just 5h/weekly). */
export function constellaMaxWindow(
  windows: readonly ConstellaQuotaWindow[],
  now = Date.now(),
): { window: ConstellaQuotaWindow; live: boolean } | null {
  const valid = windows.filter(
    (w) =>
      w.usedPercent != null &&
      Number.isFinite(w.usedPercent) &&
      !resetPassed(w, now),
  );
  if (!valid.length) return null;
  const live = valid.filter((w) => liveWindow(w, now));
  const pool = live.length ? live : valid;
  const max = pool.reduce((best, item) =>
    item.usedPercent! > best.usedPercent! ? item : best,
  );
  return { window: max, live: live.length > 0 };
}

/** Single collapsed-state reading for one AI row. Never displays token counts. */
export function constellaSummaryReading(
  agent: ConstellaHudAgent,
  now = Date.now(),
  language: Language = "zh-Hans",
  display?: QuotaDisplay,
): ConstellaSummaryReading {
  const picked = constellaMaxWindow(agent.windows, now);
  if (picked) {
    const used = picked.window.usedPercent!;
    return {
      label: quotaPercentLabel(used, display),
      used: picked.live ? used : null,
      heldUsed: picked.live ? null : used,
      level: picked.live ? constellaWindowLevel(picked.window) : "stale",
      kind: "quota",
      maxWindow: picked.window,
    };
  }
  if (agent.balances.length > 0) {
    const label =
      balanceText(agent.balances, language, true) ??
      balanceText(agent.balances, language, false) ??
      "—";
    return {
      label,
      used: null,
      heldUsed: null,
      level: constellaBalanceLevel(agent.balances),
      kind: "balance",
      maxWindow: null,
    };
  }
  if (agent.id === "opencode" && !isConstellaUnavailableStatus(agent.status)) {
    return {
      label: "免费",
      used: null,
      heldUsed: null,
      level: "normal",
      kind: "free",
      maxWindow: null,
    };
  }
  return {
    label: "—",
    used: null,
    heldUsed: null,
    level: "stale",
    kind: "unavailable",
    maxWindow: null,
  };
}

export function constellaGroupShortTitle(group: string): string {
  const trimmed = group.trim();
  if (/^gemini\b/i.test(trimmed)) return "Gemini";
  if (/claude/i.test(trimmed) && /gpt/i.test(trimmed)) return "Claude/GPT";
  return trimmed;
}

export function constellaWindowShortLabel(
  window: Pick<
    ConstellaQuotaWindow,
    "name" | "shortLabel" | "windowDurationSeconds" | "group" | "allModels"
  >,
): string {
  const rawShort = window.shortLabel?.trim() ?? "";
  let rawName = window.name?.trim() ?? "";
  if (window.group) {
    const prefix = `${window.group} · `;
    if (rawName.startsWith(prefix)) rawName = rawName.slice(prefix.length);
  }
  const candidate = rawShort || rawName;
  const generic5h = /^(5h|5\s*hours?|five\s*hour.*|session)$/i.test(candidate);
  const genericWeekly = /^(weekly|7d|7\s*days?|week|weekly\s*limit.*)$/i.test(
    candidate,
  );
  if (window.windowDurationSeconds === FIVE_HOURS_SEC) {
    return !candidate || generic5h || window.allModels ? "5h" : candidate;
  }
  if (window.windowDurationSeconds === ONE_WEEK_SEC) {
    return !candidate || genericWeekly || window.allModels
      ? "Weekly"
      : candidate;
  }
  if (generic5h) return "5h";
  if (genericWeekly) return "Weekly";
  return candidate || "额度";
}

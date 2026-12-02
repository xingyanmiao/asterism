// Pure official API list-price estimation & formatting for Constella HUD.
// Reuses @agent-hud/ui/format money formatting and @agent-hud/protocol price types.
import type { PriceRow, StatisticsCost } from "@agent-hud/protocol";
import { moneyShort, type Language } from "@agent-hud/ui/format";
import type { RecentUsage } from "./recent-usage.ts";

export interface TokenKindBreakdown {
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
  reasoning?: number;
}

export interface ApiListCostSummary {
  amounts: Record<string, number>;
  unpricedTokens?: number;
}

/**
 * Compute list-price cost for one model from token counts and per-million-token
 * API rates (`PriceRow["price"]`). Returns null when the model has no price data
 * or the resulting cost is zero / non-positive.
 */
export function estimateModelListCost(
  tokens: TokenKindBreakdown,
  price: PriceRow["price"] | null | undefined,
): { currency: string; amount: number } | null {
  if (!price || !price.currency) return null;
  const input = Math.max(0, tokens.input ?? 0);
  const output = Math.max(0, (tokens.output ?? 0) + (tokens.reasoning ?? 0));
  const cacheRead = Math.max(0, tokens.cacheRead ?? 0);
  const cacheWrite = Math.max(0, tokens.cacheWrite ?? 0);
  const amount =
    (input * price.input +
      output * price.output +
      cacheRead * price.cacheRead +
      cacheWrite * price.cacheWrite) /
    1_000_000;
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return { currency: price.currency, amount };
}

/** Merge per-model cost entries into currency totals, preserving unpriced token count. */
export function mergeApiListCosts(
  entries: readonly ({ currency: string; amount: number } | null)[],
  unpricedTokens = 0,
): ApiListCostSummary {
  const amounts: Record<string, number> = {};
  for (const entry of entries) {
    if (!entry || !Number.isFinite(entry.amount) || entry.amount <= 0) continue;
    amounts[entry.currency] = (amounts[entry.currency] ?? 0) + entry.amount;
  }
  return { amounts, unpricedTokens: Math.max(0, unpricedTokens) };
}

/** Adapt RecentUsage (24h snapshot provider recent) to ApiListCostSummary. */
export function apiListCostFromRecent(
  recent: RecentUsage | null | undefined,
): ApiListCostSummary | null {
  if (!recent) return null;
  return {
    amounts: recent.costs,
    unpricedTokens: recent.unpricedTokens,
  };
}

/**
 * Format official API list-price estimate, e.g. "按 API 价约 $12.40".
 * Returns null when there are no priced positive amounts so callers hide the item.
 */
export function formatApiListPriceText(
  cost: StatisticsCost | ApiListCostSummary | null | undefined,
  language: Language = "zh-Hans",
): string | null {
  if (!cost) return null;
  const entries = Object.entries(cost.amounts).filter(
    ([, amount]) => Number.isFinite(amount) && amount > 0,
  );
  if (!entries.length) return null;
  entries.sort(([a], [b]) =>
    a === b ? 0 : a === "USD" ? -1 : b === "USD" ? 1 : a < b ? -1 : 1,
  );
  const formatted = entries
    .map(([code, amount]) => moneyShort(amount, code, language))
    .join(" · ");
  const suffix = (cost.unpricedTokens ?? 0) > 0 ? "+" : "";
  return `按 API 价约 ${formatted}${suffix}`;
}

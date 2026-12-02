import type { Quota } from "@agent-hud/protocol";
import { agentArtworkKey } from "./agent-artwork.ts";

const agentNames = {
  claude: "Claude",
  codex: "Codex",
  antigravity: "Neon（Antigravity）",
  cursor: "Cursor",
  "grok-bot": "Grok Bot",
  deepseek: "DeepSeek Harness",
  opencode: "OpenCode",
} as const;

export type ConstellaHudAgentId = keyof typeof agentNames;
export type ConstellaEstimateQuality = "rough" | "estimated" | "direct";

export type ConstellaQuotaWindow = Quota & {
  group?: string;
  /** Local API list-price spend from resetAt minus the window duration to now,
   * or the amount Cursor reports for its dollar pool. Null if unavailable. */
  spentUSD?: number | null;
  /** Estimated full capacity at API list prices, or Cursor's reported dollar
   * limit. Null if there is no usable amount or estimated utilization is under 5%. */
  fullValueUSD?: number | null;
  /** rough for 5–20% inclusive, estimated above 20%, direct for a reported
   * dollar limit. Null when there is no full value. */
  estimateQuality?: ConstellaEstimateQuality | null;
};

export interface ConstellaPlanValue {
  /** Last 30 days of local usage priced by the Statistics ledger. */
  apiValueUSD: number | null;
  /** Monthly USD list price of the reported subscription tier. */
  monthlyUSD: number | null;
  /** apiValueUSD divided by monthlyUSD. */
  ratio: number | null;
  /** The priced local records may cover only part of the 30-day usage. */
  partial: boolean;
}

export interface ConstellaTokenBucket {
  /** Start of the UTC hour or day, in epoch milliseconds. */
  at: number;
  tokens: number;
}

export interface ConstellaOpenCodeStats {
  sessions?: number;
  messages?: number;
  tokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
}

export interface ConstellaHudAgent {
  id: ConstellaHudAgentId;
  name: string;
  iconKey: string;
  status: string;
  /** Antigravity uses Gemini for these two headline windows. */
  fiveHour: ConstellaQuotaWindow | null;
  weekly: ConstellaQuotaWindow | null;
  /** Every window, including the headline rows, for the detail view. */
  windows: ConstellaQuotaWindow[];
  /** Native readings include this object. Demo data may omit it. */
  planValue?: ConstellaPlanValue;
  balances: { currency: string; amount: number }[];
  stats: ConstellaOpenCodeStats | null;
  tokenUsage: {
    /** Sparse series. Missing buckets have no recorded tokens. */
    hourly: ConstellaTokenBucket[];
    daily: ConstellaTokenBucket[];
    /** Whether the local ledger finished indexing the requested interval. */
    hourlyComplete: boolean;
    dailyComplete: boolean;
  };
}

export interface ConstellaHudData {
  generatedAt: number;
  agents: ConstellaHudAgent[];
}

interface NativeAgent {
  id: ConstellaHudAgentId;
  status: string;
  quotas?: ConstellaQuotaWindow[];
  planValue?: ConstellaPlanValue;
  balances?: ConstellaHudAgent["balances"];
  stats?: ConstellaOpenCodeStats | null;
  daily?: ConstellaTokenBucket[];
}

interface LedgerSeries {
  buckets: {
    provider: string;
    timestamp: string;
    tokens: { total: number };
  }[];
  coverage: { complete: boolean };
}

interface NativeHudData {
  agents: NativeAgent[];
  generatedAt: number;
  hourly: LedgerSeries | null;
  daily: LedgerSeries | null;
}

function tokenBuckets(
  series: LedgerSeries | null,
  id: ConstellaHudAgentId,
  extra: readonly ConstellaTokenBucket[] = [],
): ConstellaTokenBucket[] {
  const totals = new Map<number, number>();
  for (const row of series?.buckets ?? []) {
    const source = row.provider === "grok-cli" ? "grok-bot" : row.provider;
    if (source !== id) continue;
    const at = Date.parse(row.timestamp);
    if (Number.isFinite(at)) {
      totals.set(at, (totals.get(at) ?? 0) + row.tokens.total);
    }
  }
  for (const { at, tokens } of extra) {
    totals.set(at, (totals.get(at) ?? 0) + tokens);
  }
  return [...totals]
    .sort(([a], [b]) => a - b)
    .map(([at, tokens]) => ({ at, tokens }));
}

function headline(windows: ConstellaQuotaWindow[], seconds: number) {
  const candidates = windows.filter(
    (row) => row.windowDurationSeconds === seconds && row.usedPercent != null,
  );
  return (
    candidates.find((row) => row.group === "Gemini Models") ??
    candidates.find((row) => row.allModels) ??
    candidates[0] ??
    null
  );
}

/**
 * Call with the desktop webview's Tauri invoke function. Refresh while the HUD
 * is visible and when it opens. Native CLI and opt-in account reads are cached
 * for two minutes. Changing an account switch clears the account cache.
 */
export async function fetchConstellaHudData(
  invoke: <T>(command: string) => Promise<T>,
): Promise<ConstellaHudData> {
  const data = await invoke<NativeHudData>("constella_hud_data");
  return {
    generatedAt: data.generatedAt,
    agents: data.agents.map((agent) => {
      const windows = agent.quotas ?? [];
      return {
        id: agent.id,
        name: agentNames[agent.id],
        iconKey: agentArtworkKey(agent.id),
        status: agent.status,
        fiveHour: headline(windows, 18_000),
        weekly: headline(windows, 604_800),
        windows,
        planValue: agent.planValue,
        balances: agent.balances ?? [],
        stats: agent.stats ?? null,
        tokenUsage: {
          hourly: tokenBuckets(data.hourly, agent.id),
          daily: tokenBuckets(data.daily, agent.id, agent.daily),
          hourlyComplete: data.hourly?.coverage.complete ?? false,
          dailyComplete: data.daily?.coverage.complete ?? false,
        },
      };
    }),
  };
}

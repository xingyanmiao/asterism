import { effortRank } from "./model-grouping.ts";
import type {
  ModelCompany,
  ModelCompanyGroup,
  ModelEffort,
  ModelEntry,
  ModelVariant,
} from "./model-grouping.ts";

export const EFFORT_LABELS: Readonly<Record<ModelEffort, string>> = {
  none: "None",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra",
  max: "Max",
  ultra: "Ultra",
};

export function formatEffortLabel(effort: ModelEffort | null): string {
  return effort === null ? "Default" : EFFORT_LABELS[effort];
}

export interface ModelSelection {
  readonly company: ModelCompany;
  readonly model: ModelEntry;
  readonly variant: ModelVariant;
}

export interface ModelSearchMatch {
  readonly company: ModelCompany;
  readonly model: ModelEntry;
}

const COMPANY_SEARCH_ALIASES: Readonly<Record<ModelCompany, string>> = {
  Anthropic: "anthropic claude 克劳德",
  OpenAI: "openai gpt codex",
  Google: "google gemini 谷歌",
  xAI: "xai grok",
  Cursor: "cursor composer auto 自动",
  DeepSeek: "deepseek 深度求索",
  OpenCode: "opencode",
  其他: "其他 other",
};

export function findModelSelection(
  groups: readonly ModelCompanyGroup[],
  modelId: string,
): ModelSelection | null {
  if (!modelId) return null;
  for (const group of groups) {
    for (const model of group.models) {
      const variant = model.variants.find((v) => v.id === modelId);
      if (variant) {
        return { company: group.company, model, variant };
      }
    }
  }
  return null;
}

export function findBestVariant(
  model: ModelEntry,
  desired: {
    effort: ModelEffort | null;
    fast: boolean;
    thinking: boolean;
  },
  changedAxis?: "effort" | "fast" | "thinking",
): ModelVariant {
  const exact = model.variants.find(
    (v) =>
      v.effort === desired.effort &&
      v.fast === desired.fast &&
      v.thinking === desired.thinking,
  );
  if (exact) return exact;

  let pool = model.variants;
  if (changedAxis === "effort") {
    const matched = pool.filter((v) => v.effort === desired.effort);
    if (matched.length > 0) pool = matched;
  } else if (changedAxis === "fast") {
    const matched = pool.filter((v) => v.fast === desired.fast);
    if (matched.length > 0) pool = matched;
  } else if (changedAxis === "thinking") {
    const matched = pool.filter((v) => v.thinking === desired.thinking);
    if (matched.length > 0) pool = matched;
  }

  const targetRank = effortRank(desired.effort);
  let best = pool[0] ?? model.defaultVariant;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const candidate of pool) {
    const eDist = Math.abs(effortRank(candidate.effort) - targetRank);
    const fastPenalty = candidate.fast === desired.fast ? 0 : 10;
    const thinkPenalty = candidate.thinking === desired.thinking ? 0 : 12;
    const score = eDist + fastPenalty + thinkPenalty;
    if (score < bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  return best;
}

export function formatVariantBadges(
  variant: ModelVariant,
  model: ModelEntry,
): string[] {
  if (model.variants.length <= 1) return [];
  const badges: string[] = [];
  if (model.efforts.length > 1) {
    badges.push(formatEffortLabel(variant.effort));
  }
  if (variant.fast) {
    badges.push("快速");
  }
  if (model.hasThinkingToggle && variant.thinking) {
    badges.push("深度思考");
  }
  return badges;
}

function normalizeForSearch(text: string): string {
  return text.toLowerCase().replace(/[-_./\s]+/g, "");
}

export function searchGroupedModels(
  groups: readonly ModelCompanyGroup[],
  query: string,
): ModelSearchMatch[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return [];
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const compactTokens = tokens.map(normalizeForSearch);

  const scored: { match: ModelSearchMatch; score: number }[] = [];

  for (const group of groups) {
    const companyAlias = COMPANY_SEARCH_ALIASES[group.company];
    for (const model of group.models) {
      const nameLower = model.name.toLowerCase();
      const keyLower = model.key.toLowerCase();
      const variantText = model.variants
        .map((v) => `${v.id} ${v.label}`)
        .join(" ")
        .toLowerCase();
      const featureText = [
        model.hasFast ? "快速 fast" : "",
        model.hasThinkingToggle ? "深度思考 思考 thinking" : "",
        ...model.efforts.map((e) => formatEffortLabel(e)),
      ].join(" ");
      const rawHaystack = `${nameLower} ${keyLower} ${companyAlias} ${variantText} ${featureText}`;
      const compactHaystack = normalizeForSearch(rawHaystack);

      let matchedAll = true;
      let score = 0;
      for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i]!;
        const compact = compactTokens[i]!;
        if (nameLower.includes(tok) || keyLower.includes(tok)) {
          score += nameLower.startsWith(tok) ? 0 : 1;
        } else if (rawHaystack.includes(tok)) {
          score += 2;
        } else if (compact && compactHaystack.includes(compact)) {
          score += 3;
        } else {
          matchedAll = false;
          break;
        }
      }

      if (matchedAll) {
        scored.push({ match: { company: group.company, model }, score });
      }
    }
  }

  scored.sort((a, b) => a.score - b.score);
  return scored.map((item) => item.match);
}

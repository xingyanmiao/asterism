import type { ModelOption } from "./types";

export type ModelEffort =
  "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | "ultra";

export type ModelCompany =
  | "Anthropic"
  | "OpenAI"
  | "Google"
  | "xAI"
  | "Cursor"
  | "DeepSeek"
  | "OpenCode"
  | "其他";

export interface ModelVariant {
  readonly id: string;
  readonly label: string;
  readonly tag?: string;
  readonly effort: ModelEffort | null;
  readonly fast: boolean;
  readonly thinking: boolean;
  readonly isDefault: boolean;
}

export interface ModelEntry {
  readonly key: string;
  readonly name: string;
  readonly company: ModelCompany;
  readonly variants: readonly ModelVariant[];
  readonly defaultVariant: ModelVariant;
  readonly efforts: readonly (ModelEffort | null)[];
  readonly hasFast: boolean;
  readonly hasThinkingToggle: boolean;
}

export interface ModelCompanyGroup {
  readonly company: ModelCompany;
  readonly models: readonly ModelEntry[];
}

export const COMPANY_ORDER: readonly ModelCompany[] = [
  "Anthropic",
  "OpenAI",
  "Google",
  "xAI",
  "Cursor",
  "DeepSeek",
  "OpenCode",
  "其他",
];

export const EFFORT_ORDER: readonly (ModelEffort | null)[] = [
  null,
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
];

const EFFORT_SUFFIXES: readonly (readonly [string, ModelEffort])[] = [
  ["-extra-high", "xhigh"],
  ["-minimal", "minimal"],
  ["-medium", "medium"],
  ["-xhigh", "xhigh"],
  ["-ultra", "ultra"],
  ["-none", "none"],
  ["-high", "high"],
  ["-low", "low"],
  ["-max", "max"],
];

const ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF]/g;
const NO_THINKING_RE = /\bno\s+thinking\b/i;
const THINKING_RE = /\bthinking\b/i;
const VARIANT_PAREN_RE =
  /\s*\((?:extra\s+high|no\s+thinking|minimal|medium|xhigh|ultra|none|low|high|max|fast|thinking)\)\s*$/i;
const TRAILING_PAREN_RE = /\s*(\([^)]+\))\s*$/;
const TRAILING_VARIANT_WORD_RE =
  /\s+(?:no\s+thinking|extra\s+high|thinking|minimal|medium|xhigh|ultra|none|fast|high|low|max)$/i;

function sanitizeText(text: string): string {
  return text.replace(ZERO_WIDTH_RE, "").replace(/\s+/g, " ").trim();
}

export function effortRank(effort: ModelEffort | null): number {
  const index = EFFORT_ORDER.indexOf(effort);
  return index === -1 ? EFFORT_ORDER.length : index;
}

export function inferModelCompany(id: string, label = ""): ModelCompany {
  const idLower = id.trim().toLowerCase();
  const labelLower = sanitizeText(label).toLowerCase();
  const combined = `${idLower} ${labelLower}`;

  if (idLower.startsWith("opencode/")) return "OpenCode";
  if (combined.includes("grok")) return "xAI";
  if (
    combined.includes("claude") ||
    /^(opus|sonnet|haiku)(?:$|[-.\s\d])/.test(idLower) ||
    /^(opus|sonnet|haiku)(?:$|[-.\s\d])/.test(labelLower)
  ) {
    return "Anthropic";
  }
  if (
    combined.includes("gpt") ||
    combined.includes("codex") ||
    idLower.startsWith("openai/") ||
    /(?:^|\/)o[1-9](?:$|[-.\s])/.test(idLower) ||
    /^o[1-9](?:$|[-.\s])/.test(labelLower)
  ) {
    return "OpenAI";
  }
  if (combined.includes("gemini")) return "Google";
  if (
    combined.includes("composer") ||
    /^auto(?:$|-)/.test(idLower) ||
    /^auto(?:$|\s|\()/.test(labelLower)
  ) {
    return "Cursor";
  }
  if (combined.includes("deepseek")) return "DeepSeek";
  return "其他";
}

function stripVariantFromLabel(
  cleanLabel: string,
  rawId: string,
  baseKey: string,
): string {
  if (!cleanLabel) return baseKey || rawId;
  if (cleanLabel === rawId.trim()) return baseKey;

  let work = cleanLabel;
  while (VARIANT_PAREN_RE.test(work)) {
    const next = work.replace(VARIANT_PAREN_RE, "").trim();
    if (!next) break;
    work = next;
  }

  let preservedTag = "";
  const parenMatch = TRAILING_PAREN_RE.exec(work);
  if (parenMatch && parenMatch[1]) {
    const candidate = work.slice(0, parenMatch.index).trim();
    if (candidate) {
      preservedTag = parenMatch[1];
      work = candidate;
    }
  }

  while (TRAILING_VARIANT_WORD_RE.test(work)) {
    const next = work.replace(TRAILING_VARIANT_WORD_RE, "").trim();
    if (!next) break;
    work = next;
  }

  const result = preservedTag ? `${work} ${preservedTag}`.trim() : work.trim();
  return result || cleanLabel;
}

function parseVariant(option: ModelOption) {
  const rawId = option.id;
  const rawLabel = sanitizeText(option.label) || rawId;
  let base = rawId.trim();
  let effort: ModelEffort | null = null;
  let fast = false;
  let thinkingFromId: boolean | null = null;

  for (let step = 0; step < 4; step++) {
    const lower = base.toLowerCase();
    let matched = false;

    if (!fast && lower.endsWith("-fast") && base.length > 5) {
      base = base.slice(0, -5);
      fast = true;
      matched = true;
      continue;
    }
    if (thinkingFromId === null) {
      if (lower.endsWith("-no-thinking") && base.length > 12) {
        base = base.slice(0, -12);
        thinkingFromId = false;
        matched = true;
        continue;
      }
      if (lower.endsWith("-thinking") && base.length > 9) {
        base = base.slice(0, -9);
        thinkingFromId = true;
        matched = true;
        continue;
      }
    }
    if (effort === null) {
      for (const [suffix, value] of EFFORT_SUFFIXES) {
        if (lower.endsWith(suffix) && base.length > suffix.length) {
          base = base.slice(0, -suffix.length);
          effort = value;
          matched = true;
          break;
        }
      }
      if (matched) continue;
    }
    break;
  }

  const labelNoThinking = NO_THINKING_RE.test(rawLabel);
  const labelThinking = !labelNoThinking && THINKING_RE.test(rawLabel);
  const thinking =
    thinkingFromId !== null
      ? thinkingFromId
      : labelNoThinking
        ? false
        : labelThinking;
  const isDefault =
    effort === null &&
    !fast &&
    !thinking &&
    !labelNoThinking &&
    thinkingFromId === null;

  const baseKey = base || rawId;
  return {
    baseKey,
    cleanedName: stripVariantFromLabel(rawLabel, rawId, baseKey),
    rawLabel,
    variant: {
      id: rawId,
      label: rawLabel,
      ...(option.tag !== undefined ? { tag: option.tag } : {}),
      effort,
      fast,
      thinking,
      isDefault,
    } satisfies ModelVariant,
  };
}

function pickDefaultVariant(variants: readonly ModelVariant[]): ModelVariant {
  return (
    variants.find((v) => v.isDefault) ??
    variants.find((v) => v.effort === null && !v.fast && !v.thinking) ??
    variants.find((v) => v.effort === null && !v.fast) ??
    variants.find((v) => v.effort === null) ??
    variants.find((v) => v.effort === "medium" && !v.fast && !v.thinking) ??
    variants.find((v) => v.effort === "medium" && !v.fast) ??
    variants.find((v) => v.effort === "medium") ??
    variants.find((v) => !v.fast && !v.thinking) ??
    variants.find((v) => !v.fast) ??
    variants[0]!
  );
}

export function groupModels(
  models: readonly ModelOption[],
): ModelCompanyGroup[] {
  interface Bucket {
    readonly key: string;
    readonly company: ModelCompany;
    readonly items: ReturnType<typeof parseVariant>[];
  }

  const buckets = new Map<string, Bucket>();
  for (const option of models) {
    const parsed = parseVariant(option);
    const company = inferModelCompany(option.id, option.label);
    const mapKey = `${company}::${parsed.baseKey.toLowerCase()}`;
    let bucket = buckets.get(mapKey);
    if (!bucket) {
      bucket = { key: parsed.baseKey, company, items: [] };
      buckets.set(mapKey, bucket);
    }
    bucket.items.push(parsed);
  }

  const byCompany = new Map<ModelCompany, ModelEntry[]>();
  for (const bucket of buckets.values()) {
    const sorted = [...bucket.items].sort((a, b) => {
      const eDiff = effortRank(a.variant.effort) - effortRank(b.variant.effort);
      if (eDiff !== 0) return eDiff;
      if (a.variant.thinking !== b.variant.thinking) {
        return a.variant.thinking ? 1 : -1;
      }
      return a.variant.fast === b.variant.fast ? 0 : a.variant.fast ? 1 : -1;
    });

    const variants = sorted.map((item) => item.variant);
    const nonFastNames = sorted
      .filter((i) => !i.variant.fast)
      .map((i) => i.cleanedName);
    const namePool =
      nonFastNames.length > 0 ? nonFastNames : sorted.map((i) => i.cleanedName);
    const displayName =
      sorted.length === 1
        ? sorted[0]!.rawLabel
        : namePool.reduce((a, b) => (b.length > a.length ? b : a));

    const effortSet = new Set(variants.map((v) => v.effort));
    const entry: ModelEntry = {
      key: bucket.key,
      name: displayName,
      company: bucket.company,
      variants,
      defaultVariant: pickDefaultVariant(variants),
      efforts: EFFORT_ORDER.filter((e) => effortSet.has(e)),
      hasFast: variants.some((v) => v.fast) && variants.some((v) => !v.fast),
      hasThinkingToggle:
        variants.some((v) => v.thinking) && variants.some((v) => !v.thinking),
    };

    const list = byCompany.get(bucket.company) ?? [];
    list.push(entry);
    byCompany.set(bucket.company, list);
  }

  return COMPANY_ORDER.filter((c) => byCompany.has(c)).map((company) => ({
    company,
    models: byCompany.get(company)!,
  }));
}

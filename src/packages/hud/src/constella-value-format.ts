// Pure formatting helpers for Constella detail-panel full-value estimates and
// 30-day plan value comparison. Zero DOM/React imports.
import {
  listPrice,
  locale,
  moneyCompact,
  moneyShort,
  numberFormat,
  type Language,
} from "@agent-hud/ui/format";
import type {
  ConstellaEstimateQuality,
  ConstellaPlanValue,
  ConstellaQuotaWindow,
} from "./constella-hud-data.ts";

export interface ConstellaQuotaEstimateCopy {
  text: string;
  tooltip: string;
  quality: ConstellaEstimateQuality;
  /** True for "rough" estimates so UI renders in a dimmer tone. */
  muted: boolean;
}

export interface ConstellaPlanValueCopy {
  title: string;
  text: string;
  note: string | null;
  apiValueText: string | null;
  monthlyText: string | null;
  ratioText: string | null;
  partial: boolean;
}

/**
 * Format a non-negative USD amount cleanly for Constella value copy:
 * - $0 -> "$0"
 * - < $0.095 -> moneyShort ("$0.04", "<$0.01")
 * - < $10 -> integer or 1 decimal ("$2", "$2.2", "$5.9")
 * - < $999.5 -> integer via listPrice ("$20", "$83", "$999")
 * - >= $999.5 -> compact via moneyCompact ("$1.0k", "$1.3k")
 */
export function formatConstellaUsd(
  amount: number | null | undefined,
  language: Language = "zh-Hans",
): string | null {
  if (amount == null || !Number.isFinite(amount) || amount < 0) return null;
  if (amount === 0) return listPrice(0, "USD", language);
  if (amount < 0.095) return moneyShort(amount, "USD", language);
  if (amount < 10) {
    const rounded = Math.round(amount * 10) / 10;
    if (rounded >= 10 || Number.isInteger(rounded)) {
      return listPrice(rounded, "USD", language);
    }
    return numberFormat(locale(language), {
      style: "currency",
      currency: "USD",
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(rounded);
  }
  if (amount < 999.5) return listPrice(Math.round(amount), "USD", language);
  return moneyCompact(amount, "USD", language);
}

/** Format a subscription's monthly USD list price ("$20", "$19.99", "$200"). */
export function formatConstellaMonthlyUsd(
  amount: number | null | undefined,
  language: Language = "zh-Hans",
): string | null {
  if (amount == null || !Number.isFinite(amount) || amount <= 0) return null;
  if (amount >= 999.5) return moneyCompact(amount, "USD", language);
  return listPrice(amount, "USD", language);
}

/**
 * Build the detail-panel full-value estimate line + hover tooltip for one
 * quota window. Returns null when fullValueUSD or estimateQuality is absent
 * or invalid so callers never show 0 or NaN.
 */
export function formatQuotaFullValue(
  window: Pick<
    ConstellaQuotaWindow,
    "fullValueUSD" | "spentUSD" | "estimateQuality"
  >,
  language: Language = "zh-Hans",
): ConstellaQuotaEstimateCopy | null {
  const { fullValueUSD, spentUSD, estimateQuality } = window;
  if (
    !estimateQuality ||
    fullValueUSD == null ||
    !Number.isFinite(fullValueUSD) ||
    fullValueUSD <= 0
  ) {
    return null;
  }
  const fullText = formatConstellaUsd(fullValueUSD, language);
  if (!fullText) return null;
  const spentText = formatConstellaUsd(spentUSD, language);

  if (estimateQuality === "direct") {
    return {
      text: spentText
        ? `额度 ${fullText}，已用 ${spentText}`
        : `额度 ${fullText}`,
      tooltip: spentText
        ? `服务方直接上报的美元额度 ${fullText}，当前已用 ${spentText}。`
        : `服务方直接上报的美元额度 ${fullText}。`,
      quality: "direct",
      muted: false,
    };
  }

  const tooltip = spentText
    ? `本窗口已用部分按官方 API 价折算 ${spentText}，除以已用百分比得出。只算本机记录到的用量。`
    : "本窗口已用部分按官方 API 价折算后，除以已用百分比得出。只算本机记录到的用量。";

  if (estimateQuality === "rough") {
    return {
      text: `满额粗估 ${fullText}`,
      tooltip,
      quality: "rough",
      muted: true,
    };
  }

  return {
    text: `满额约值 ${fullText}（按 API 价估算）`,
    tooltip,
    quality: "estimated",
    muted: false,
  };
}

function formatRatioSegment(ratio: number, partial: boolean): string | null {
  if (!Number.isFinite(ratio) || ratio <= 0) return null;
  if (ratio < 0.05) {
    if (partial) {
      return ratio >= 0.01 ? `≥${ratio.toFixed(2)} 倍` : ">0 倍";
    }
    return "不足 0.1 倍";
  }
  const value = ratio.toFixed(1);
  return partial ? `≥${value} 倍` : `约 ${value} 倍`;
}

/**
 * Build copy for the bottom "套餐价值" card inside the Constella detail panel.
 * Returns null when neither 30-day API value nor monthly fee is available.
 */
export function formatPlanValue(
  planValue: ConstellaPlanValue | null | undefined,
  language: Language = "zh-Hans",
): ConstellaPlanValueCopy | null {
  if (!planValue) return null;
  const hasApi =
    planValue.apiValueUSD != null &&
    Number.isFinite(planValue.apiValueUSD) &&
    planValue.apiValueUSD > 0;
  const hasMonthly =
    planValue.monthlyUSD != null &&
    Number.isFinite(planValue.monthlyUSD) &&
    planValue.monthlyUSD > 0;
  if (!hasApi && !hasMonthly) return null;

  const partial = Boolean(planValue.partial);
  const apiText = hasApi
    ? formatConstellaUsd(planValue.apiValueUSD, language)
    : null;
  const monthlyText = hasMonthly
    ? formatConstellaMonthlyUsd(planValue.monthlyUSD, language)
    : null;
  const note = hasApi && partial ? "只含本机记录" : null;

  if (apiText && monthlyText) {
    const rawRatio =
      planValue.ratio != null &&
      Number.isFinite(planValue.ratio) &&
      planValue.ratio > 0
        ? planValue.ratio
        : planValue.apiValueUSD! / planValue.monthlyUSD!;
    const ratioText = formatRatioSegment(rawRatio, partial);
    const apiSegment = partial
      ? `近 30 天按 API 价 ≥${apiText}`
      : `近 30 天按 API 价约 ${apiText}`;
    const parts = [apiSegment, `月费 ${monthlyText}`];
    if (ratioText) parts.push(ratioText);
    return {
      title: "套餐价值",
      text: parts.join("，"),
      note,
      apiValueText: apiText,
      monthlyText,
      ratioText,
      partial,
    };
  }

  if (apiText) {
    return {
      title: "套餐价值",
      text: partial
        ? `近 30 天按 API 价 ≥${apiText}`
        : `近 30 天按 API 价约 ${apiText}`,
      note,
      apiValueText: apiText,
      monthlyText: null,
      ratioText: null,
      partial,
    };
  }

  return {
    title: "套餐价值",
    text: `月费 ${monthlyText}，近 30 天暂无本机用量记录`,
    note: null,
    apiValueText: null,
    monthlyText,
    ratioText: null,
    partial,
  };
}

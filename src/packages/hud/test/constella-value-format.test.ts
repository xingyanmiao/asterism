import assert from "node:assert/strict";
import test from "node:test";
import {
  formatConstellaMonthlyUsd,
  formatConstellaUsd,
  formatPlanValue,
  formatQuotaFullValue,
} from "../src/constella-value-format.ts";

test("formatConstellaUsd formats clean USD amounts under $1000 and compacts $1000+", () => {
  assert.equal(formatConstellaUsd(0), "$0");
  assert.equal(formatConstellaUsd(0.004), "<$0.01");
  assert.equal(formatConstellaUsd(0.05), "$0.05");
  assert.equal(formatConstellaUsd(2.2), "$2.2");
  assert.equal(formatConstellaUsd(2.0), "$2");
  assert.equal(formatConstellaUsd(9.96), "$10");
  assert.equal(formatConstellaUsd(20), "$20");
  assert.equal(formatConstellaUsd(83.33), "$83");
  assert.equal(formatConstellaUsd(1260), "$1.3k");
  assert.equal(formatConstellaUsd(null), null);
  assert.equal(formatConstellaUsd(undefined), null);
  assert.equal(formatConstellaUsd(Number.NaN), null);
  assert.equal(formatConstellaUsd(Number.POSITIVE_INFINITY), null);
  assert.equal(formatConstellaUsd(-5), null);

  assert.equal(formatConstellaMonthlyUsd(20), "$20");
  assert.equal(formatConstellaMonthlyUsd(19.99), "$19.99");
  assert.equal(formatConstellaMonthlyUsd(200), "$200");
  assert.equal(formatConstellaMonthlyUsd(0), null);
  assert.equal(formatConstellaMonthlyUsd(null), null);
  assert.equal(formatConstellaMonthlyUsd(Number.NaN), null);
});

test("formatQuotaFullValue handles estimated, rough, direct, and tooltip copy", () => {
  const estimated = formatQuotaFullValue({
    fullValueUSD: 83.4,
    spentUSD: 25.1,
    estimateQuality: "estimated",
  });
  assert.deepEqual(estimated, {
    text: "满额约值 $83（按 API 价估算）",
    tooltip:
      "本窗口已用部分按官方 API 价折算 $25，除以已用百分比得出。只算本机记录到的用量。",
    quality: "estimated",
    muted: false,
  });

  const estimatedDecimalSpent = formatQuotaFullValue({
    fullValueUSD: 83,
    spentUSD: 5.9,
    estimateQuality: "estimated",
  });
  assert.equal(
    estimatedDecimalSpent?.tooltip,
    "本窗口已用部分按官方 API 价折算 $5.9，除以已用百分比得出。只算本机记录到的用量。",
  );

  const rough = formatQuotaFullValue({
    fullValueUSD: 83.2,
    spentUSD: 6.4,
    estimateQuality: "rough",
  });
  assert.deepEqual(rough, {
    text: "满额粗估 $83",
    tooltip:
      "本窗口已用部分按官方 API 价折算 $6.4，除以已用百分比得出。只算本机记录到的用量。",
    quality: "rough",
    muted: true,
  });

  const roughMissingSpent = formatQuotaFullValue({
    fullValueUSD: 50,
    spentUSD: null,
    estimateQuality: "rough",
  });
  assert.equal(roughMissingSpent?.text, "满额粗估 $50");
  assert.equal(
    roughMissingSpent?.tooltip,
    "本窗口已用部分按官方 API 价折算后，除以已用百分比得出。只算本机记录到的用量。",
  );

  const direct = formatQuotaFullValue({
    fullValueUSD: 20,
    spentUSD: 2.2,
    estimateQuality: "direct",
  });
  assert.deepEqual(direct, {
    text: "额度 $20，已用 $2.2",
    tooltip: "服务方直接上报的美元额度 $20，当前已用 $2.2。",
    quality: "direct",
    muted: false,
  });

  const directZeroSpent = formatQuotaFullValue({
    fullValueUSD: 20,
    spentUSD: 0,
    estimateQuality: "direct",
  });
  assert.equal(directZeroSpent?.text, "额度 $20，已用 $0");

  const directMissingSpent = formatQuotaFullValue({
    fullValueUSD: 20,
    spentUSD: null,
    estimateQuality: "direct",
  });
  assert.equal(directMissingSpent?.text, "额度 $20");
});

test("formatQuotaFullValue returns null when fullValueUSD or quality is missing, zero, or invalid", () => {
  assert.equal(
    formatQuotaFullValue({
      fullValueUSD: null,
      spentUSD: 5,
      estimateQuality: "estimated",
    }),
    null,
  );
  assert.equal(
    formatQuotaFullValue({
      fullValueUSD: undefined,
      spentUSD: 5,
      estimateQuality: "rough",
    }),
    null,
  );
  assert.equal(
    formatQuotaFullValue({
      fullValueUSD: 0,
      spentUSD: 0,
      estimateQuality: "estimated",
    }),
    null,
  );
  assert.equal(
    formatQuotaFullValue({
      fullValueUSD: -10,
      spentUSD: 0,
      estimateQuality: "direct",
    }),
    null,
  );
  assert.equal(
    formatQuotaFullValue({
      fullValueUSD: Number.NaN,
      spentUSD: 5,
      estimateQuality: "estimated",
    }),
    null,
  );
  assert.equal(
    formatQuotaFullValue({
      fullValueUSD: Number.POSITIVE_INFINITY,
      spentUSD: 5,
      estimateQuality: "estimated",
    }),
    null,
  );
  assert.equal(
    formatQuotaFullValue({
      fullValueUSD: 83,
      spentUSD: 20,
      estimateQuality: null,
    }),
    null,
  );
  assert.equal(
    formatQuotaFullValue({
      fullValueUSD: 83,
      spentUSD: 20,
      estimateQuality: undefined,
    }),
    null,
  );
});

test("formatPlanValue formats complete, partial, monthly-missing, and empty states", () => {
  const full = formatPlanValue({
    apiValueUSD: 84,
    monthlyUSD: 20,
    ratio: 4.2,
    partial: false,
  });
  assert.deepEqual(full, {
    title: "套餐价值",
    text: "近 30 天按 API 价约 $84，月费 $20，约 4.2 倍",
    note: null,
    apiValueText: "$84",
    monthlyText: "$20",
    ratioText: "约 4.2 倍",
    partial: false,
  });

  const partial = formatPlanValue({
    apiValueUSD: 24,
    monthlyUSD: 20,
    ratio: 1.2,
    partial: true,
  });
  assert.deepEqual(partial, {
    title: "套餐价值",
    text: "近 30 天按 API 价 ≥$24，月费 $20，≥1.2 倍",
    note: "只含本机记录",
    apiValueText: "$24",
    monthlyText: "$20",
    ratioText: "≥1.2 倍",
    partial: true,
  });

  const derivedRatio = formatPlanValue({
    apiValueUSD: 50,
    monthlyUSD: 20,
    ratio: null,
    partial: false,
  });
  assert.equal(
    derivedRatio?.text,
    "近 30 天按 API 价约 $50，月费 $20，约 2.5 倍",
  );

  const fractionalMonthly = formatPlanValue({
    apiValueUSD: 40,
    monthlyUSD: 19.99,
    ratio: 2,
    partial: false,
  });
  assert.equal(
    fractionalMonthly?.text,
    "近 30 天按 API 价约 $40，月费 $19.99，约 2.0 倍",
  );

  const tinyRatio = formatPlanValue({
    apiValueUSD: 0.4,
    monthlyUSD: 20,
    ratio: 0.02,
    partial: false,
  });
  assert.equal(
    tinyRatio?.text,
    "近 30 天按 API 价约 $0.4，月费 $20，不足 0.1 倍",
  );

  const noMonthly = formatPlanValue({
    apiValueUSD: 62.6,
    monthlyUSD: null,
    ratio: null,
    partial: false,
  });
  assert.equal(noMonthly?.text, "近 30 天按 API 价约 $63");
  assert.equal(noMonthly?.note, null);

  const noMonthlyPartial = formatPlanValue({
    apiValueUSD: 62.6,
    monthlyUSD: null,
    ratio: null,
    partial: true,
  });
  assert.equal(noMonthlyPartial?.text, "近 30 天按 API 价 ≥$63");
  assert.equal(noMonthlyPartial?.note, "只含本机记录");

  const monthlyOnly = formatPlanValue({
    apiValueUSD: null,
    monthlyUSD: 20,
    ratio: null,
    partial: false,
  });
  assert.equal(monthlyOnly?.text, "月费 $20，近 30 天暂无本机用量记录");
  assert.equal(monthlyOnly?.note, null);

  assert.equal(formatPlanValue(null), null);
  assert.equal(formatPlanValue(undefined), null);
  assert.equal(
    formatPlanValue({
      apiValueUSD: null,
      monthlyUSD: null,
      ratio: null,
      partial: false,
    }),
    null,
  );
  assert.equal(
    formatPlanValue({
      apiValueUSD: 0,
      monthlyUSD: 0,
      ratio: null,
      partial: true,
    }),
    null,
  );
  assert.equal(
    formatPlanValue({
      apiValueUSD: Number.NaN,
      monthlyUSD: Number.NaN,
      ratio: Number.NaN,
      partial: false,
    }),
    null,
  );
});

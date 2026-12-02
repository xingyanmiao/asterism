import assert from "node:assert/strict";
import test from "node:test";
import type { IslandEvent, PriceRow } from "@agent-hud/protocol";
import type {
  ConstellaHudAgent,
  ConstellaQuotaWindow,
} from "../src/constella-hud-data.ts";
import {
  constellaMaxWindow,
  constellaSummaryReading,
  constellaWindowShortLabel,
} from "../src/constella-hud-logic.ts";
import {
  buildConstellaHoverContent,
  formatConstellaHoverText,
} from "../src/constella-hover-logic.ts";
import {
  buildConstellaTokenSeries,
  constellaAgentsToVendors,
  formatConstellaReset,
} from "../src/constella-detail-logic.ts";
import {
  apiListCostFromRecent,
  estimateModelListCost,
  formatApiListPriceText,
  mergeApiListCosts,
} from "../src/constella-pricing.ts";
import {
  appendEnvelopeEvents,
  clearVendorEnvelopes,
  dismissEnvelopeEvent,
  layoutConstellaEnvelopes,
  rectsOverlap,
  shouldShowEnvelope,
} from "../src/constella-envelope.ts";

const NOW = Date.parse("2026-12-02T12:00:00Z");

function makeWindow(
  overrides: Partial<ConstellaQuotaWindow>,
): ConstellaQuotaWindow {
  return {
    id: "w-1",
    vendor: "claude",
    name: "5h",
    usedPercent: 40,
    resetAt: "2026-12-02T15:00:00Z",
    status: "normal",
    account: null,
    windowDurationSeconds: 18_000,
    ...overrides,
  };
}

function makeAgent(
  overrides: Partial<ConstellaHudAgent> & Pick<ConstellaHudAgent, "id">,
): ConstellaHudAgent {
  return {
    name: overrides.id,
    iconKey: overrides.id === "codex" ? "openai" : overrides.id,
    status: "已安装",
    fiveHour: null,
    weekly: null,
    windows: [],
    balances: [],
    stats: null,
    tokenUsage: {
      hourly: [],
      daily: [],
      hourlyComplete: true,
      dailyComplete: true,
    },
    ...overrides,
  };
}

test("collapsed summary picks max usedPercent across ALL windows (not just 5h and weekly)", () => {
  const claude = makeAgent({
    id: "claude",
    name: "Claude",
    windows: [
      makeWindow({ id: "5h", name: "5h", usedPercent: 45, status: "normal" }),
      makeWindow({
        id: "7d",
        name: "Weekly",
        windowDurationSeconds: 604_800,
        usedPercent: 36,
        status: "normal",
      }),
      makeWindow({
        id: "opus",
        name: "Opus",
        shortLabel: "Opus",
        windowDurationSeconds: 604_800,
        usedPercent: 92,
        status: "critical",
      }),
    ],
  });
  const picked = constellaMaxWindow(claude.windows, NOW);
  assert.equal(picked?.window.id, "opus");
  assert.equal(picked?.live, true);

  const summary = constellaSummaryReading(claude, NOW, "zh-Hans");
  assert.equal(summary.label, "92%");
  assert.equal(summary.used, 92);
  assert.equal(summary.level, "critical");

  // Antigravity: Claude/GPT group window is higher than Gemini headline windows.
  const neon = makeAgent({
    id: "antigravity",
    name: "Neon（Antigravity）",
    windows: [
      makeWindow({
        id: "g5",
        vendor: "antigravity",
        group: "Gemini Models",
        name: "Gemini Models · 5h",
        usedPercent: 41,
        status: "normal",
      }),
      makeWindow({
        id: "cg7",
        vendor: "antigravity",
        group: "Claude and GPT models",
        name: "Claude and GPT models · weekly",
        windowDurationSeconds: 604_800,
        usedPercent: 78,
        status: "warning",
      }),
    ],
  });
  const neonSummary = constellaSummaryReading(neon, NOW, "zh-Hans");
  assert.equal(neonSummary.label, "78%");
  assert.equal(neonSummary.level, "warning");
});

test("collapsed summary handles expired/stale windows, DeepSeek balance, OpenCode free (never tokens), and disabled/signed-out grey dash", () => {
  const expiredOnly = makeAgent({
    id: "codex",
    windows: [
      makeWindow({
        usedPercent: 88,
        resetAt: "2026-12-02T11:00:00Z", // already passed
        status: "warning",
      }),
    ],
  });
  assert.equal(constellaSummaryReading(expiredOnly, NOW).label, "—");
  assert.equal(constellaSummaryReading(expiredOnly, NOW).level, "stale");

  const staleOnly = makeAgent({
    id: "codex",
    windows: [
      makeWindow({
        usedPercent: 55,
        status: "stale",
      }),
    ],
  });
  const staleReading = constellaSummaryReading(staleOnly, NOW);
  assert.equal(staleReading.label, "55%");
  assert.equal(staleReading.used, null);
  assert.equal(staleReading.heldUsed, 55);
  assert.equal(staleReading.level, "stale");

  const deepseek = makeAgent({
    id: "deepseek",
    balances: [{ currency: "CNY", amount: -0.02 }],
  });
  const dsReading = constellaSummaryReading(deepseek, NOW, "zh-Hans");
  assert.equal(dsReading.label, "-¥0.02");
  assert.equal(dsReading.level, "critical");

  const opencode = makeAgent({
    id: "opencode",
    status: "已安装",
    stats: { tokens: 1_040_000, sessions: 12, messages: 80 },
    tokenUsage: {
      hourly: [{ at: NOW - 1_000, tokens: 1_000_000 }],
      daily: [],
      hourlyComplete: true,
      dailyComplete: true,
    },
  });
  const ocReading = constellaSummaryReading(opencode, NOW, "zh-Hans");
  assert.equal(ocReading.label, "免费");
  assert.equal(ocReading.level, "normal");
  assert.ok(!ocReading.label.includes("M"));

  const cursorOff = makeAgent({
    id: "cursor",
    status: "已关闭额度读取",
  });
  const cursorReading = constellaSummaryReading(cursorOff, NOW, "zh-Hans");
  assert.equal(cursorReading.label, "—");
  assert.equal(cursorReading.level, "stale");

  // Adapter never leaks token usage onto HUDVendor.usage.
  const vendors = constellaAgentsToVendors(
    [opencode, cursorOff],
    {
      sessions: [],
      approvals: [],
    },
    NOW,
    "zh-Hans",
  );
  assert.equal(vendors[0].usage, null);
  assert.equal(vendors[0].constellaLabel, "免费");
  assert.equal(vendors[1].constellaLabel, "—");
});

test("hover capsule lists ALL quota windows, groups Antigravity, fills missing 5h/Weekly with —, shows status when unavailable, and never shows tokens", () => {
  // Single window present -> missing Weekly filled with —.
  const partialClaude = makeAgent({
    id: "claude",
    name: "Claude",
    windows: [
      makeWindow({ id: "5h", name: "5h", usedPercent: 70, status: "warning" }),
      makeWindow({
        id: "sonnet",
        name: "Sonnet",
        shortLabel: "Sonnet",
        windowDurationSeconds: 604_800,
        allModels: false,
        usedPercent: 25,
        status: "normal",
      }),
    ],
    tokenUsage: {
      hourly: [{ at: NOW, tokens: 500_000 }],
      daily: [],
      hourlyComplete: true,
      dailyComplete: true,
    },
  });
  const claudeHover = buildConstellaHoverContent(partialClaude, NOW);
  assert.equal(claudeHover.groups.length, 1);
  assert.deepEqual(
    claudeHover.groups[0].items.map((i) => `${i.label} ${i.value}`),
    ["5h 70%", "Weekly —", "Sonnet 25%"],
  );
  assert.ok(!formatConstellaHoverText(claudeHover).includes("500"));

  // Missing Weekly entirely when only 5h exists -> adds Weekly —.
  const only5h = makeAgent({
    id: "codex",
    windows: [makeWindow({ id: "5h", usedPercent: 89, status: "warning" })],
  });
  assert.equal(
    formatConstellaHoverText(buildConstellaHoverContent(only5h, NOW)),
    "5h 89%  Weekly —",
  );

  // Antigravity two groups: Gemini & Claude/GPT, 2 items each.
  const neon = makeAgent({
    id: "antigravity",
    windows: [
      makeWindow({
        id: "g7",
        group: "Gemini Models",
        name: "Gemini Models · weekly",
        windowDurationSeconds: 604_800,
        usedPercent: 31,
        status: "normal",
      }),
      makeWindow({
        id: "g5",
        group: "Gemini Models",
        name: "Gemini Models · 5h",
        windowDurationSeconds: 18_000,
        usedPercent: 61,
        status: "normal",
      }),
      makeWindow({
        id: "c7",
        group: "Claude and GPT models",
        name: "Claude and GPT models · weekly",
        windowDurationSeconds: 604_800,
        usedPercent: 41,
        status: "normal",
      }),
      makeWindow({
        id: "c5",
        group: "Claude and GPT models",
        name: "Claude and GPT models · 5h",
        windowDurationSeconds: 18_000,
        usedPercent: 0,
        status: "normal",
      }),
    ],
  });
  const neonHover = buildConstellaHoverContent(neon, NOW);
  assert.equal(neonHover.groups.length, 2);
  assert.equal(neonHover.groups[0].title, "Gemini");
  assert.equal(neonHover.groups[1].title, "Claude/GPT");
  assert.equal(
    formatConstellaHoverText(neonHover),
    "Gemini: 5h 61%  Weekly 31% / Claude/GPT: 5h 0%  Weekly 41%",
  );

  // Disabled / signed-out shows Chinese status.
  const cursorOff = makeAgent({ id: "cursor", status: "已关闭额度读取" });
  assert.equal(
    formatConstellaHoverText(buildConstellaHoverContent(cursorOff, NOW)),
    "已关闭额度读取",
  );
  const grokOut = makeAgent({ id: "grok-bot", status: "未登录" });
  assert.equal(
    formatConstellaHoverText(buildConstellaHoverContent(grokOut, NOW)),
    "未登录",
  );

  // OpenCode hover shows 免费 + 5h/Weekly dashes, never token count.
  const opencode = makeAgent({
    id: "opencode",
    status: "已安装",
    stats: { tokens: 1_500_000 },
  });
  const ocHoverText = formatConstellaHoverText(
    buildConstellaHoverContent(opencode, NOW),
  );
  assert.equal(ocHoverText, "免费 / 5h —  Weekly —");
  assert.ok(!ocHoverText.includes("1.5M"));

  // DeepSeek balance-only hover.
  const deepseek = makeAgent({
    id: "deepseek",
    balances: [{ currency: "CNY", amount: -0.02 }],
  });
  assert.equal(
    formatConstellaHoverText(buildConstellaHoverContent(deepseek, NOW)),
    "余额 -¥0.02",
  );

  assert.equal(
    constellaWindowShortLabel({
      name: "Gemini Models · 5h",
      group: "Gemini Models",
      windowDurationSeconds: 18_000,
    }),
    "5h",
  );
});

test("reset countdown text formats hours+minutes, sub-minute, multi-day, passed, and null with exact time", () => {
  const twoThirteen = formatConstellaReset("2026-12-02T14:13:00Z", NOW, "UTC");
  assert.equal(twoThirteen.countdown, "2 小时 13 分后重置");
  assert.equal(twoThirteen.exactTime, "今天 14:13");
  assert.equal(twoThirteen.text, "2 小时 13 分后重置 · 今天 14:13");

  const subMin = formatConstellaReset("2026-12-02T12:00:30Z", NOW, "UTC");
  assert.equal(subMin.countdown, "不到 1 分钟后重置");

  const minsOnly = formatConstellaReset("2026-12-02T12:45:00Z", NOW, "UTC");
  assert.equal(minsOnly.countdown, "45 分钟后重置");

  const tomorrow = formatConstellaReset("2026-12-03T09:00:00Z", NOW, "UTC");
  assert.equal(tomorrow.countdown, "21 小时后重置");
  assert.equal(tomorrow.exactTime, "明天 09:00");

  const multiDay = formatConstellaReset("2026-12-05T17:00:00Z", NOW, "UTC");
  assert.equal(multiDay.countdown, "3 天 5 小时后重置");
  assert.equal(multiDay.exactTime, "12月5日 17:00");

  const passed = formatConstellaReset("2026-12-02T11:59:00Z", NOW, "UTC");
  assert.equal(passed.countdown, "即将重置");
  assert.equal(passed.passed, true);

  const missing = formatConstellaReset(null, NOW, "UTC");
  assert.equal(missing.countdown, null);
  assert.equal(missing.text, "暂无重置时间");
});

test("token histogram builds dense 24h and 14d buckets, merges duplicates, and marks empty state", () => {
  const hourNow = Date.parse("2026-12-02T12:30:00Z");
  const currentHourStart = Date.parse("2026-12-02T12:00:00Z");
  const prevHourStart = Date.parse("2026-12-02T11:00:00Z");

  const hourly = buildConstellaTokenSeries(
    [
      { at: prevHourStart, tokens: 1_000 },
      { at: prevHourStart + 60_000, tokens: 500 }, // same hour slot -> merged
      { at: currentHourStart, tokens: 3_000 },
      { at: currentHourStart - 30 * 3_600_000, tokens: 9_999 }, // outside 24h window
    ],
    "24h",
    hourNow,
    "UTC",
  );
  assert.equal(hourly.bars.length, 24);
  assert.equal(hourly.hasData, true);
  assert.equal(hourly.total, 4_500);
  assert.equal(hourly.peak, 3_000);
  assert.equal(hourly.bars[23].tokens, 3_000);
  assert.equal(hourly.bars[23].ratio, 1);
  assert.equal(hourly.bars[23].rangeLabel, "12:00–13:00");
  assert.equal(hourly.bars[22].tokens, 1_500);
  assert.equal(hourly.bars[22].ratio, 0.5);
  assert.equal(hourly.bars[0].tokens, 0);

  const daily = buildConstellaTokenSeries(
    [{ at: Date.parse("2026-12-02T00:00:00Z"), tokens: 12_000 }],
    "14d",
    hourNow,
    "UTC",
  );
  assert.equal(daily.bars.length, 14);
  assert.equal(daily.bars[13].tokens, 12_000);
  assert.equal(daily.bars[13].rangeLabel, "12月2日");

  const empty = buildConstellaTokenSeries([], "24h", hourNow, "UTC");
  assert.equal(empty.bars.length, 24);
  assert.equal(empty.hasData, false);
  assert.equal(empty.emptyText, "暂无用量记录");
});

test("official API list-price conversion calculates from PriceRow rates, formats cleanly, and hides unpriced models", () => {
  const rate: PriceRow["price"] = {
    origin: "catalog",
    currency: "USD",
    input: 3, // $3 / 1M input
    output: 15, // $15 / 1M output
    cacheRead: 0.3, // $0.30 / 1M cache read
    cacheWrite: 3.75, // $3.75 / 1M cache write
  };
  const cost = estimateModelListCost(
    { input: 1_000_000, output: 500_000, cacheRead: 2_000_000, cacheWrite: 0 },
    rate,
  );
  // 3 + 7.5 + 0.6 = 11.10
  assert.deepEqual(cost, { currency: "USD", amount: 11.1 });
  assert.equal(estimateModelListCost({ input: 500_000 }, null), null);
  assert.equal(estimateModelListCost({ input: 0, output: 0 }, rate), null);

  const merged = mergeApiListCosts([cost, { currency: "USD", amount: 1.3 }], 0);
  assert.equal(formatApiListPriceText(merged, "zh-Hans"), "按 API 价约 $12.40");

  const partial = mergeApiListCosts([cost], 20_000);
  assert.equal(
    formatApiListPriceText(partial, "zh-Hans"),
    "按 API 价约 $11.10+",
  );

  const multiCurrency = formatApiListPriceText(
    { amounts: { CNY: 45.6, USD: 12.4 }, unpricedTokens: 0 },
    "zh-Hans",
  );
  assert.equal(multiCurrency, "按 API 价约 $12.40 · ¥45.60");

  // Unpriced / zero / null -> returns null so UI hides the section.
  assert.equal(formatApiListPriceText(null, "zh-Hans"), null);
  assert.equal(
    formatApiListPriceText({ amounts: { USD: 0 }, unpricedTokens: 1000 }),
    null,
  );
  assert.equal(
    formatApiListPriceText(
      apiListCostFromRecent({ tokens: 5000, costs: {}, unpricedTokens: 5000 }),
      "zh-Hans",
    ),
    null,
  );
});

test("envelope visibility, queue operations, resting anchors, and collision-free dodging across edges", () => {
  const evt = (id: string, source: string): IslandEvent => ({
    id,
    kind: "completion",
    at: "2026-12-02T12:00:00Z",
    source,
  });
  const allowed = new Set(["claude", "openai"]);
  let map = appendEnvelopeEvents(
    {},
    [
      evt("e1", "claude"),
      evt("e2", "claude"),
      evt("e1", "claude"), // duplicate ignored
      { ...evt("e3", "claude"), islandAlert: false }, // silent ignored
      evt("e4", "cursor"), // not in allowed
    ],
    allowed,
  );
  assert.equal(map.claude.length, 2);
  assert.equal(map.claude[0].id, "e2"); // newest first
  assert.equal(map.cursor, undefined);
  assert.equal(shouldShowEnvelope(map.claude), true);
  assert.equal(shouldShowEnvelope(map.claude, { hidesMessages: true }), false);
  assert.equal(shouldShowEnvelope(map.claude, { silenced: true }), false);
  assert.equal(shouldShowEnvelope(undefined), false);

  map = dismissEnvelopeEvent(map, "claude", "e2");
  assert.equal(map.claude.length, 1);
  map = clearVendorEnvelopes(map, "claude");
  assert.equal(shouldShowEnvelope(map.claude), false);

  // Vertical left edge: resting at outer-bottom corner, dodges hover capsule & detail panel.
  const screen = { width: 1440, height: 900 };
  const leftStrip = { x: 0, y: 200, width: 76, height: 220 };
  const vMetrics = {
    centers: [24, 62, 100],
    mark: 22,
    padding: { top: 8, right: 10, bottom: 8, left: 10 },
  };
  const restingLeft = layoutConstellaEnvelopes({
    edge: "left",
    strip: leftStrip,
    metrics: vMetrics,
    vendorKeys: ["claude", "openai", "antigravity"],
    counts: { claude: 2, openai: 1 },
    surfaceVisible: false,
    screen,
  });
  assert.equal(restingLeft.length, 2);
  assert.ok(restingLeft[0].rect.x > leftStrip.x + leftStrip.width);
  assert.equal(restingLeft[0].dodged, false);

  // Hover capsule extends right on claude row: claude envelope dodges past capsule, openai stays put.
  const claudeCapsule = { x: 40, y: 210, width: 180, height: 28 };
  const dodgedCapsule = layoutConstellaEnvelopes({
    edge: "left",
    strip: leftStrip,
    metrics: vMetrics,
    vendorKeys: ["claude", "openai", "antigravity"],
    counts: { claude: 2, openai: 1 },
    surfaceRect: claudeCapsule,
    surfaceVisible: true,
    screen,
  });
  assert.equal(dodgedCapsule[0].dodged, true);
  assert.equal(rectsOverlap(dodgedCapsule[0].rect, claudeCapsule), false);
  assert.equal(dodgedCapsule[1].dodged, false);
  assert.equal(rectsOverlap(dodgedCapsule[1].rect, claudeCapsule), false);

  // Horizontal top edge: resting directly below icon; dodges downward below detail panel.
  const topStrip = { x: 500, y: 0, width: 320, height: 34 };
  const hMetrics = {
    centers: [30, 110, 190],
    mark: 22,
    padding: { top: 6, right: 10, bottom: 6, left: 10 },
  };
  const restingTop = layoutConstellaEnvelopes({
    edge: "top",
    strip: topStrip,
    metrics: hMetrics,
    vendorKeys: ["claude", "openai", "antigravity"],
    counts: { claude: 1 },
    surfaceVisible: false,
    screen,
  });
  assert.equal(restingTop[0].rect.y, topStrip.y + topStrip.height + 6);
  const topPanel = { x: 480, y: 40, width: 380, height: 280 };
  const dodgedTop = layoutConstellaEnvelopes({
    edge: "top",
    strip: topStrip,
    metrics: hMetrics,
    vendorKeys: ["claude", "openai", "antigravity"],
    counts: { claude: 1 },
    surfaceRect: topPanel,
    surfaceVisible: true,
    screen,
  });
  assert.equal(dodgedTop[0].dodged, true);
  assert.ok(dodgedTop[0].rect.y >= topPanel.y + topPanel.height);
  assert.equal(rectsOverlap(dodgedTop[0].rect, topPanel), false);
});

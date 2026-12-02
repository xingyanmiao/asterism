import assert from "node:assert/strict";
import test from "node:test";
import { fetchConstellaHudData } from "../src/constella-hud-data.ts";

test("Constella keeps both Antigravity groups and buckets local token usage", async () => {
  const timestamp = "2026-12-02T16:00:00Z";
  const response = {
    generatedAt: Date.parse(timestamp),
    agents: [
      {
        id: "antigravity",
        status: "已安装",
        quotas: [
          {
            group: "Claude and GPT models",
            windowDurationSeconds: 18000,
            usedPercent: 0,
            resetAt: null,
          },
          {
            group: "Gemini Models",
            windowDurationSeconds: 18000,
            usedPercent: 59,
            resetAt: timestamp,
          },
        ],
      },
      { id: "cursor", status: "已关闭额度读取" },
    ],
    hourly: {
      coverage: { complete: true },
      buckets: [2, 3].map((total) => ({
        provider: "antigravity",
        timestamp,
        tokens: { total },
      })),
    },
    daily: null,
  };
  const data = await fetchConstellaHudData(async <T>(command: string) => {
    assert.equal(command, "constella_hud_data");
    return response as T;
  });
  const [neon, cursor] = data.agents;
  assert.equal(neon.iconKey, "antigravity");
  assert.equal(neon.fiveHour?.usedPercent, 59);
  assert.equal(neon.windows.length, 2);
  assert.deepEqual(neon.tokenUsage.hourly, [
    { at: Date.parse(timestamp), tokens: 5 },
  ]);
  assert.equal(neon.tokenUsage.dailyComplete, false);
  assert.equal(cursor.status, "已关闭额度读取");
  assert.equal(cursor.weekly, null);
});

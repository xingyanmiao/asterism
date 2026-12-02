import assert from "node:assert/strict";
import { test } from "node:test";
import { groupRuns, RUN_GAP_MS } from "../src/chat/runs.ts";

function localIso(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second = 0,
): string {
  return new Date(year, month - 1, day, hour, minute, second).toISOString();
}

function makeMessage(
  id: string,
  from: string,
  to: string[],
  sentAt: string,
) {
  return { id, from, to, sentAt };
}

test("groupRuns merges consecutive messages from the same sender and splits on sender change", () => {
  const runs = groupRuns([
    makeMessage(
      "1",
      "claude-code",
      ["xingyan"],
      localIso(2026, 12, 2, 10, 0, 0),
    ),
    makeMessage(
      "2",
      "claude-code",
      ["xingyan"],
      localIso(2026, 12, 2, 10, 1, 0),
    ),
    makeMessage(
      "3",
      "claude-code",
      ["xingyan"],
      localIso(2026, 12, 2, 10, 2, 0),
    ),
    makeMessage("4", "codex", ["xingyan"], localIso(2026, 12, 2, 10, 2, 30)),
    makeMessage(
      "5",
      "claude-code",
      ["xingyan"],
      localIso(2026, 12, 2, 10, 3, 0),
    ),
  ]);

  assert.deepEqual(
    runs.map((r) => r.isFirstInRun),
    [true, false, false, true, true],
  );
  assert.deepEqual(
    runs.map((r) => r.position),
    ["start", "middle", "end", "single", "single"],
  );
});

test("groupRuns splits when the gap between messages exceeds 5 minutes", () => {
  assert.equal(RUN_GAP_MS, 5 * 60_000);
  const runs = groupRuns([
    makeMessage(
      "1",
      "claude-code",
      ["xingyan"],
      localIso(2026, 12, 2, 10, 0, 0),
    ),
    makeMessage(
      "2",
      "claude-code",
      ["xingyan"],
      localIso(2026, 12, 2, 10, 5, 0),
    ),
    makeMessage(
      "3",
      "claude-code",
      ["xingyan"],
      localIso(2026, 12, 2, 10, 10, 1),
    ),
  ]);

  assert.deepEqual(
    runs.map((r) => r.isFirstInRun),
    [true, false, true],
  );
  assert.deepEqual(
    runs.map((r) => r.position),
    ["start", "end", "single"],
  );
});

test("groupRuns splits across a day divider even within 5 minutes", () => {
  const runs = groupRuns([
    makeMessage(
      "1",
      "claude-code",
      ["xingyan"],
      localIso(2026, 12, 2, 23, 59, 0),
    ),
    makeMessage(
      "2",
      "claude-code",
      ["xingyan"],
      localIso(2026, 12, 3, 0, 1, 0),
    ),
  ]);

  assert.deepEqual(
    runs.map((r) => r.showDay),
    [true, true],
  );
  assert.deepEqual(
    runs.map((r) => r.isFirstInRun),
    [true, true],
  );
});

test("groupRuns splits when recipients change and ignores recipient order", () => {
  const runs = groupRuns([
    makeMessage(
      "1",
      "xingyan",
      ["claude-code"],
      localIso(2026, 12, 2, 14, 0, 0),
    ),
    makeMessage(
      "2",
      "xingyan",
      ["claude-code"],
      localIso(2026, 12, 2, 14, 1, 0),
    ),
    makeMessage("3", "xingyan", ["codex"], localIso(2026, 12, 2, 14, 2, 0)),
    makeMessage(
      "4",
      "xingyan",
      ["claude-code", "codex"],
      localIso(2026, 12, 2, 14, 3, 0),
    ),
    makeMessage(
      "5",
      "xingyan",
      ["codex", "claude-code"],
      localIso(2026, 12, 2, 14, 4, 0),
    ),
    makeMessage("6", "xingyan", [], localIso(2026, 12, 2, 14, 5, 0)),
  ]);

  assert.deepEqual(
    runs.map((r) => r.isFirstInRun),
    [true, false, true, true, false, true],
  );
});

test("groupRuns groups consecutive handoffs per sender and separates them from regular bubbles", () => {
  const messages = [
    makeMessage(
      "h1",
      "claude-code",
      ["codex"],
      localIso(2026, 12, 2, 15, 0, 0),
    ),
    makeMessage(
      "h2",
      "claude-code",
      ["antigravity"],
      localIso(2026, 12, 2, 15, 1, 0),
    ),
    makeMessage(
      "m1",
      "claude-code",
      ["xingyan"],
      localIso(2026, 12, 2, 15, 2, 0),
    ),
    makeMessage(
      "h3",
      "claude-code",
      ["codex"],
      localIso(2026, 12, 2, 15, 3, 0),
    ),
    makeMessage(
      "h4",
      "codex",
      ["claude-code"],
      localIso(2026, 12, 2, 15, 4, 0),
    ),
    makeMessage(
      "h5",
      "codex",
      ["claude-code"],
      localIso(2026, 12, 2, 15, 10, 0),
    ),
  ];

  const runs = groupRuns(messages, {
    isHandoff: (message) => message.id.startsWith("h"),
  });

  assert.deepEqual(
    runs.map((r) => r.isFirstInRun),
    [true, false, true, true, true, true],
  );
});

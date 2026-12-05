import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgentProgress } from "../src/constella/overview/types.ts";
import { formatElapsed } from "../src/constella/status-strip/elapsed.ts";
import {
  memberTaskDisplay,
  taskIcon,
} from "../src/constella/status-strip/task-display.ts";

test("formats elapsed seconds, minutes and hours from millisecond timestamps", () => {
  const startedAt = 1_796_169_601_000;
  assert.equal(formatElapsed(startedAt, startedAt - 1000), "0秒");
  assert.equal(formatElapsed(startedAt, startedAt + 999), "0秒");
  assert.equal(formatElapsed(startedAt, startedAt + 17_900), "17秒");
  assert.equal(formatElapsed(startedAt, startedAt + 80_000), "1分20秒");
  assert.equal(formatElapsed(startedAt, startedAt + 3_599_000), "59分59秒");
  assert.equal(formatElapsed(startedAt, startedAt + 3_600_000), "1小时0分");
  assert.equal(formatElapsed(startedAt, startedAt + 3_925_000), "1小时5分");
});

test("member states select the task title, elapsed time and status icon", () => {
  const member = {
    memberId: "codex",
    name: "Codex",
    kind: "codex",
    taskTitle: "复查",
    startedAt: 1234,
  } as const;
  const cases: [AgentProgress["status"], string, number?, string?][] = [
    ["idle", "无"],
    ["working", "复查", 1234, "思考中"],
    ["done", "复查", undefined, "已完成"],
    ["partial", "复查"],
    ["error", "复查", undefined, "出错"],
  ];
  for (const [status, title, startedAt, label] of cases) {
    assert.deepEqual(memberTaskDisplay({ ...member, status }), {
      title,
      startedAt,
    });
    assert.equal(taskIcon(status)?.label, label);
  }
});

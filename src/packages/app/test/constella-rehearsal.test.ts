import assert from "node:assert/strict";
import { test } from "node:test";
import {
  memberProgress,
  rehearsalTasks,
  type RehearsalEvent,
} from "../src/constella/rehearsal.ts";

test("maps group rehearsal chains to tasks, ordered stages and message lanes", () => {
  const at = "2026-12-02T00:00:00Z";
  const records: RehearsalEvent[] = [
    {
      at,
      messageId: "batch-1",
      chainId: "batch-1",
      target: "codex",
      summary: "本来会叫醒 Codex",
      decision: "wouldWake",
    },
    {
      at,
      messageId: "msg-2",
      chainId: "batch-1",
      target: "cursor",
      summary: "被拦下：已全部暂停",
      decision: "blocked",
    },
    {
      at,
      messageId: "msg-3",
      chainId: "msg-3",
      target: null,
      summary: "无需叫醒成员",
      decision: "noWake",
    },
    {
      at,
      messageId: "older",
      chainId: "older",
      target: null,
      summary: "无需叫醒成员",
      decision: "noWake",
      triggerTitle: "已存的触发标题",
    },
  ];
  const message = { groupId: "group", from: "xingyan", to: [], sentAt: at };
  const tasks = rehearsalTasks("group", records, [
    { ...message, id: "batch-1", body: "原文", summary: "做任务" },
    { ...message, id: "msg-2", from: "codex", body: "😀".repeat(45) },
    { ...message, id: "msg-3", body: "第一句。第二句" },
    { ...message, id: "other", groupId: "other", body: "别群消息" },
  ]);
  assert.deepEqual(
    tasks.map(({ id, title, rehearsal, percent }) => ({
      id,
      title,
      rehearsal,
      percent,
    })),
    [
      { id: "older", title: "已存的触发标题", rehearsal: true, percent: 0 },
      { id: "msg-3", title: "第一句", rehearsal: true, percent: 0 },
      { id: "batch-1", title: "做任务", rehearsal: true, percent: 0 },
    ],
  );
  assert.deepEqual(tasks[1]?.stages, []);
  assert.deepEqual(tasks[2]?.stages, [
    {
      id: "batch-1",
      actor: "codex",
      after: [],
      summary: "本来会叫醒 Codex",
      state: "waiting",
    },
    {
      id: "msg-2",
      actor: "cursor",
      after: ["batch-1"],
      summary: "被拦下：已全部暂停",
      state: "failed",
    },
  ]);
  assert.deepEqual(tasks[2]?.events, [
    { id: "batch-1", actor: "xingyan", at, oneLine: "做任务", kind: "message" },
    {
      id: "msg-2",
      actor: "codex",
      at,
      oneLine: "😀".repeat(40),
      kind: "message",
    },
    {
      id: "msg-3",
      actor: "xingyan",
      at,
      oneLine: "第一句。第二句",
      kind: "message",
    },
  ]);
});

test("uses the resolved supervisor without making up member progress", () => {
  assert.deepEqual(
    memberProgress([{ id: "codex", name: "Codex", kind: "codex" }], "codex"),
    [
      {
        memberId: "codex",
        name: "Codex",
        kind: "codex",
        status: "idle",
        isSupervisor: true,
      },
    ],
  );
});

test("shows a completed Claude wake as live and attaches usage to the reply dot", () => {
  const at = "2026-12-02T00:00:00Z";
  const [task] = rehearsalTasks(
    "group",
    [
      {
        at,
        chainId: "trigger",
        messageId: "trigger",
        target: "claude-code",
        decision: "woke",
        outcome: "done",
        tokens: 52,
        replyId: "reply",
        summary: "Claude 已回复星衍。",
      },
    ],
    [
      {
        groupId: "group",
        id: "reply",
        from: "claude-code",
        to: ["xingyan"],
        sentAt: at,
        body: "收到",
      },
    ],
  );
  assert.equal(task?.rehearsal, false);
  assert.equal(task?.state, "done");
  assert.equal(task?.percent, 100);
  assert.equal(task?.events.length, 1);
  assert.equal(task?.events[0]?.tokens, 52);
  assert.equal(task?.events[0]?.id, "reply");
});

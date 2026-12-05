import assert from "node:assert/strict";
import { test } from "node:test";
import {
  availableAgentsToAdd,
  clearOverrideFields,
  filterGroupMemberAgents,
  formatGroupNoteTime,
  isLimitsInherited,
  isModelInherited,
  isRoleInherited,
  isThinkingInherited,
  orderGroupMemoryNotes,
  patchGroupLimitOverrides,
  resolveGroupMemorySource,
  resolveMemberOverrideStatus,
} from "../src/chat/group-info-helpers.ts";
import type { AgentProfile } from "../src/constella/extensions/types.ts";

function makeAgent(overrides: Partial<AgentProfile> = {}): AgentProfile {
  return {
    id: "claude-code",
    name: "Claude",
    source: { kind: "local", tool: "claude-code" },
    status: "installed",
    model: "claude-sonnet-4-6",
    availableModels: [],
    roleDescription: "负责统筹与审核",
    thinkingEffort: "medium",
    thinkingCapability: { supported: true },
    ...overrides,
  };
}

test("field-level inheritance checks distinguish inherited defaults from explicit overrides", () => {
  assert.equal(isModelInherited(undefined), true);
  assert.equal(isModelInherited({}), true);
  assert.equal(isModelInherited({ model: "" }), true);
  assert.equal(isModelInherited({ model: "   " }), true);
  assert.equal(isModelInherited({ model: "claude-opus-4-6" }), false);

  assert.equal(isThinkingInherited(undefined, true), true);
  assert.equal(isThinkingInherited({ thinkingEffort: "high" }, true), false);
  assert.equal(isThinkingInherited({ thinkingEffort: "high" }, false), true);

  assert.equal(isRoleInherited(undefined), true);
  assert.equal(isRoleInherited({ roleDescription: "" }), false);
  assert.equal(isRoleInherited({ roleDescription: "前端主程" }), false);

  assert.equal(isLimitsInherited(undefined), true);
  assert.equal(isLimitsInherited({}), true);
  assert.equal(isLimitsInherited({ daily: 10 }), false);
  assert.equal(isLimitsInherited({ hourly: 2 }), false);
  assert.equal(isLimitsInherited({ daily: 0, hourly: 0 }), false);
});

test("resolveMemberOverrideStatus summarizes model, thinking, and limit inheritance without counting role", () => {
  const agent = makeAgent();
  const globalLimits = { daily: 30, hourly: 6 };

  const allDefault = resolveMemberOverrideStatus({
    agent,
    overrides: { roleDescription: "本群分工" },
    globalLimits,
    limitOverride: undefined,
  });
  assert.equal(allDefault.isInherited, true);
  assert.equal(allDefault.overrideCount, 0);
  assert.equal(allDefault.roleInherited, false);
  assert.equal(allDefault.effectiveModel, "claude-sonnet-4-6");
  assert.equal(allDefault.effectiveThinking, "medium");
  assert.deepEqual(allDefault.effectiveLimits, { daily: 30, hourly: 6 });

  const partialOverride = resolveMemberOverrideStatus({
    agent,
    overrides: { model: "claude-opus-4-6" },
    globalLimits,
    limitOverride: { hourly: 3 },
  });
  assert.equal(partialOverride.isInherited, false);
  assert.equal(partialOverride.overrideCount, 2);
  assert.equal(partialOverride.modelInherited, false);
  assert.equal(partialOverride.thinkingInherited, true);
  assert.equal(partialOverride.limitsInherited, false);
  assert.equal(partialOverride.dailyInherited, true);
  assert.equal(partialOverride.hourlyInherited, false);
  assert.equal(partialOverride.effectiveModel, "claude-opus-4-6");
  assert.deepEqual(partialOverride.effectiveLimits, { daily: 30, hourly: 3 });

  const unsupportedThinking = makeAgent({
    id: "cursor",
    name: "Cursor",
    source: { kind: "local", tool: "cursor" },
    thinkingEffort: null,
    thinkingCapability: { supported: false },
  });
  const cursorStatus = resolveMemberOverrideStatus({
    agent: unsupportedThinking,
    overrides: { thinkingEffort: "high" },
    globalLimits: { daily: 20, hourly: 6 },
  });
  assert.equal(cursorStatus.thinkingInherited, true);
  assert.equal(cursorStatus.effectiveThinking, null);
  assert.equal(cursorStatus.isInherited, true);
});

test("clearOverrideFields resets selected fields while preserving existing overrides", () => {
  const original = {
    model: "claude-opus-4-6",
    thinkingEffort: "high" as const,
    roleDescription: "守住设计规范",
  };
  assert.deepEqual(clearOverrideFields(original, ["model", "thinkingEffort"]), {
    roleDescription: "守住设计规范",
  });
  assert.deepEqual(clearOverrideFields(original, ["roleDescription"]), {
    model: "claude-opus-4-6",
    thinkingEffort: "high",
  });
  assert.deepEqual(clearOverrideFields(undefined, ["model"]), {});
});

test("patchGroupLimitOverrides updates one member cleanly and preserves other groups and members", () => {
  const initial = {
    g1: { codex: { daily: 12 } },
    g2: { "claude-code": { hourly: 4 } },
  };
  const added = patchGroupLimitOverrides<string>(initial, "g1", "claude-code", {
    daily: 15,
    hourly: 5,
  });
  assert.deepEqual(added, {
    g1: { codex: { daily: 12 }, "claude-code": { daily: 15, hourly: 5 } },
    g2: { "claude-code": { hourly: 4 } },
  });
  assert.deepEqual(initial, {
    g1: { codex: { daily: 12 } },
    g2: { "claude-code": { hourly: 4 } },
  });

  const clearedOne = patchGroupLimitOverrides<string>(
    added,
    "g1",
    "claude-code",
    null,
  );
  assert.deepEqual(clearedOne, {
    g1: { codex: { daily: 12 } },
    g2: { "claude-code": { hourly: 4 } },
  });

  const clearedGroup = patchGroupLimitOverrides<string>(
    clearedOne,
    "g1",
    "codex",
    {},
  );
  assert.deepEqual(clearedGroup, {
    g2: { "claude-code": { hourly: 4 } },
  });

  const protoSafe = patchGroupLimitOverrides<string>({}, "__proto__", "codex", {
    daily: 5,
  });
  assert.equal(Object.hasOwn(protoSafe, "__proto__"), true);
  assert.deepEqual(protoSafe["__proto__"], { codex: { daily: 5 } });
});

test("filterGroupMemberAgents and availableAgentsToAdd scope overrides and additions to current group", () => {
  const claude = makeAgent({ id: "claude-code", name: "Claude" });
  const codex = makeAgent({
    id: "codex",
    name: "Codex",
    source: { kind: "local", tool: "codex" },
  });
  const neon = makeAgent({
    id: "antigravity",
    name: "Neon",
    source: { kind: "local", tool: "antigravity" },
  });

  const members = [
    { id: "xingyan", name: "星衍", kind: "human" as const, isMe: true },
    { id: "codex", name: "Codex", kind: "codex" as const },
    { id: "claude-code", name: "Claude", kind: "claude" as const },
  ];

  assert.deepEqual(
    filterGroupMemberAgents(members, [claude, codex, neon]).map((a) => a.id),
    ["codex", "claude-code"],
  );
  assert.deepEqual(
    availableAgentsToAdd(members, [claude, codex, neon]).map((a) => a.id),
    ["antigravity"],
  );
});

test("resolveGroupMemorySource binds group memory directly to the active drawer group", () => {
  assert.deepEqual(resolveGroupMemorySource(undefined, { inTauri: true }), {
    kind: "none",
    groupId: null,
    canLoad: false,
    canEdit: false,
    reason: "当前未选择群聊。",
  });

  const activeGroup = {
    id: "g-123",
    name: "研发群",
    managed: true,
    archived: false,
  };
  assert.deepEqual(resolveGroupMemorySource(activeGroup, { inTauri: false }), {
    kind: "unavailable",
    groupId: "g-123",
    groupName: "研发群",
    canLoad: false,
    canEdit: false,
    reason: "当前不在星汇桌面环境中，无法读取群聊记忆。",
  });

  assert.deepEqual(
    resolveGroupMemorySource(
      { id: "legacy", name: "旧群", managed: false, archived: false },
      { inTauri: true },
    ),
    {
      kind: "unmanaged",
      groupId: "legacy",
      groupName: "旧群",
      canLoad: false,
      canEdit: false,
      reason: "这个旧群还没有群文件夹，暂不支持群记忆。",
    },
  );

  assert.deepEqual(resolveGroupMemorySource(activeGroup, { inTauri: true }), {
    kind: "ready",
    groupId: "g-123",
    groupName: "研发群",
    archived: false,
    canLoad: true,
    canEdit: true,
  });

  assert.deepEqual(
    resolveGroupMemorySource(
      { id: "g-arch", name: "归档群", managed: true, archived: true },
      { inTauri: true },
    ),
    {
      kind: "ready",
      groupId: "g-arch",
      groupName: "归档群",
      archived: true,
      canLoad: true,
      canEdit: true,
    },
  );
});

test("orderGroupMemoryNotes returns newest-first copy and formatGroupNoteTime formats relative dates", () => {
  const notes = [
    { id: "1", at: "2026-12-01T08:00:00Z", by: "claude-code", text: "first" },
    { id: "2", at: "2026-12-02T09:00:00Z", by: "codex", text: "second" },
  ];
  const ordered = orderGroupMemoryNotes(notes);
  assert.deepEqual(
    ordered.map((n) => n.id),
    ["2", "1"],
  );
  assert.deepEqual(
    notes.map((n) => n.id),
    ["1", "2"],
  );

  const now = new Date(2026, 11, 2, 15, 0, 0);
  const today = new Date(2026, 11, 2, 9, 5, 0).toISOString();
  const yesterday = new Date(2026, 11, 1, 18, 30, 0).toISOString();
  const lastYear = new Date(2025, 4, 3, 10, 0, 0).toISOString();

  assert.match(formatGroupNoteTime(today, now), /^今天 \d{2}:\d{2}$/);
  assert.match(formatGroupNoteTime(yesterday, now), /^昨天 \d{2}:\d{2}$/);
  assert.match(
    formatGroupNoteTime(lastYear, now),
    /^2025年5月3日 \d{2}:\d{2}$/,
  );
  assert.equal(formatGroupNoteTime("not-a-date", now), "not-a-date");
});

test("Codex model changes resolve inherited effort and Fast against the effective model", () => {
  const agent = makeAgent({
    id: "codex",
    source: { kind: "local", tool: "codex" },
    model: "",
    fast: true,
    thinkingEffort: "ultra",
    availableModels: [
      {
        id: "deep",
        label: "Deep",
        isDefault: true,
        supportedLevels: ["high", "ultra"],
        supportsFast: true,
      },
      {
        id: "standard",
        label: "Standard",
        supportedLevels: ["low", "xhigh"],
        supportsFast: false,
      },
    ],
  });
  const defaults = resolveMemberOverrideStatus({ agent });
  assert.equal(defaults.effectiveThinking, "ultra");
  assert.equal(defaults.effectiveFast, true);
  assert.equal(defaults.fastInherited, true);

  const switched = resolveMemberOverrideStatus({
    agent,
    overrides: { model: "standard" },
  });
  assert.equal(switched.effectiveThinking, "xhigh");
  assert.equal(switched.effectiveFast, false);
  assert.equal(switched.supportsFast, false);

  const override = { fast: false, thinkingEffort: "xhigh" } as const;
  const explicitlyOff = resolveMemberOverrideStatus({
    agent,
    overrides: override,
  });
  assert.equal(explicitlyOff.effectiveThinking, "high");
  assert.equal(explicitlyOff.effectiveFast, false);
  assert.equal(explicitlyOff.fastInherited, false);
  assert.equal(explicitlyOff.overrideCount, 2);
  assert.deepEqual(clearOverrideFields(override, ["fast"]), {
    thinkingEffort: "xhigh",
  });
  assert.deepEqual(clearOverrideFields(override, ["thinkingEffort"]), {
    fast: false,
  });
});

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  agentProfiles,
  formatEffortLabel,
  type Discovery,
  type ModelEffort,
  formatModelOption,
  resolveAgentFields,
  setGroupOverride,
} from "../src/constella/agent-settings.ts";

test("group fields override global fields, which override automatic values", () => {
  const automatic = {
    model: "",
    roleDescription: "自动分工",
    thinkingEffort: "medium",
  } as const;
  const global = { model: "sonnet", roleDescription: "全局分工" };
  const group = { model: "opus", roleDescription: "" };

  assert.deepEqual(resolveAgentFields(automatic, global, group), {
    model: "opus",
    roleDescription: "",
    thinkingEffort: "medium",
  });
  assert.deepEqual(resolveAgentFields(automatic, global), {
    ...global,
    thinkingEffort: "medium",
  });
  assert.deepEqual(resolveAgentFields(automatic), automatic);
});

test("an explicit value survives changes to global defaults and removal restores inheritance", () => {
  const saved = setGroupOverride({}, "研发", "codex", { model: "gpt-5.2" });
  const changedGlobal = { model: "gpt-5.2-codex" };
  const automatic = { model: "" };
  assert.deepEqual(
    resolveAgentFields(automatic, changedGlobal, saved["研发"].codex),
    {
      model: "gpt-5.2",
    },
  );
  const reset = setGroupOverride(saved, "研发", "codex", {});
  assert.deepEqual(reset, {});
  assert.deepEqual(
    resolveAgentFields(automatic, changedGlobal, reset["研发"]?.codex),
    changedGlobal,
  );
  assert.deepEqual(saved, { 研发: { codex: { model: "gpt-5.2" } } });
});

test("agmsg names are treated as plain data keys", () => {
  const saved = setGroupOverride({}, "__proto__", "codex", {
    roleDescription: "",
  });
  assert.equal(Object.hasOwn(saved, "__proto__"), true);
  assert.deepEqual(saved.__proto__, { codex: { roleDescription: "" } });
  assert.deepEqual(setGroupOverride(saved, "__proto__", "codex", {}), {});
});

test("model labels include the ID once and preserve version numbers", () => {
  assert.equal(
    formatModelOption({ id: "claude-opus-5-5", label: "Opus 5.5" }),
    "Opus 5.5 · claude-opus-5-5",
  );
  assert.equal(
    formatModelOption({
      id: "opencode/big-pickle",
      label: "opencode/big-pickle",
    }),
    "opencode/big-pickle",
  );
});

test("effort labels include all CLI levels and Codex Fast defaults to off", () => {
  assert.deepEqual(
    [
      null,
      "none",
      "minimal",
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
      "ultra",
    ].map((effort) => formatEffortLabel(effort as ModelEffort | null)),
    [
      "Default",
      "None",
      "Minimal",
      "Low",
      "Medium",
      "High",
      "Extra",
      "Max",
      "Ultra",
    ],
  );
  const discovery: Discovery = {
    defaultSupervisor: "Claude",
    agents: [
      { id: "claude-code", name: "Claude", path: null, version: null },
      { id: "codex", name: "Codex", path: null, version: null },
    ],
  };
  const [claude, codex] = agentProfiles(discovery, {});
  assert.deepEqual(claude.thinkingCapability.supportedLevels, [
    "low",
    "medium",
    "high",
    "xhigh",
    "max",
  ]);
  assert.equal(claude.fast, undefined);
  assert.equal(codex.fast, false);
  assert.equal(
    agentProfiles(discovery, {
      codex: { fast: true, thinkingEffort: "ultra" },
    })[1].thinkingEffort,
    "ultra",
  );
});

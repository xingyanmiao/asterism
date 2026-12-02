import assert from "node:assert/strict";
import { test } from "node:test";
import { handoffLine } from "../src/chat/handoff.ts";

test("shows explicit handoff lines and uses compact fallbacks without exposing results", () => {
  const assignment = {
    id: "1",
    groupId: "group",
    from: "claude-code",
    to: ["codex"],
    body: `${"测".repeat(35)}\n\n1. 步骤正文`,
    sentAt: "2026-12-02T00:00:00Z",
  };
  assert.equal(
    handoffLine({ ...assignment, summary: "在查\n进度" }, []),
    "在查 进度",
  );
  assert.equal(
    handoffLine(assignment, []),
    `Claude → Codex：${"测".repeat(30)}`,
  );
  assert.equal(
    handoffLine(
      {
        ...assignment,
        from: "codex",
        to: ["claude-code"],
        body: "私下交付的正文\n\n完成的步骤：1、3（共 3 步）",
      },
      [],
    ),
    "Codex 完成了 2/3 步",
  );
  assert.equal(handoffLine({ ...assignment, to: ["xingyan"] }, []), undefined);
  assert.equal(handoffLine({ ...assignment, from: "xingyan" }, []), undefined);
});

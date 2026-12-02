import assert from "node:assert/strict";
import test from "node:test";
import {
  droppedRecipient,
  mentionAt,
  mentionChoices,
  RECIPIENT_DRAG_TYPE,
  recipientRequest,
  selectRecipient,
} from "../src/chat/recipients.ts";
import type { Member } from "../src/chat/types.ts";

const members: Member[] = [
  { id: "xingyan", name: "星衍", kind: "human", isMe: true },
  { id: "claude-code", name: "Claude", kind: "claude" },
  { id: "codex", name: "Codex", kind: "codex" },
];

test("dragging Codex and selecting it via @ produce the same recipient payload", () => {
  const selected = ["claude-code"];
  const body = "你好@co";
  const mention = mentionAt(body, body.length)!;
  const choices = mentionChoices(members, selected, mention.query);
  assert.deepEqual(
    choices.map((member) => member.id),
    ["codex"],
  );

  const dropped = droppedRecipient(
    { getData: (type) => (type === RECIPIENT_DRAG_TYPE ? "codex" : "") },
    "codex",
  );
  assert.equal(dropped, "codex");
  const fromDrag = selectRecipient(selected, members, dropped!);
  const fromMention = selectRecipient(selected, members, choices[0].id);
  assert.deepEqual(recipientRequest(fromDrag), recipientRequest(fromMention));
  assert.deepEqual(recipientRequest(fromDrag), {
    recipients: ["claude-code", "codex"],
  });
  assert.deepEqual(selectRecipient(fromDrag, members, "codex"), fromDrag);
  assert.deepEqual(selectRecipient(fromDrag, members, "xingyan"), fromDrag);
});

test("removing the last recipient sends the empty selection for broadcast", () => {
  const chips = ["codex"].filter((id) => id !== "codex");
  assert.deepEqual(recipientRequest(chips), { recipients: [] });
});

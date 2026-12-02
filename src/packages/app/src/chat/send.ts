import { invoke } from "@tauri-apps/api/core";
import type { Draft } from "./SendComposer";
import { storeAttachment } from "./attachment-api";
import { MAX_ATTACHMENTS } from "./attachments";
import { displayNameForId } from "./members";
import { recipientRequest } from "./recipients";

export interface SendResult {
  id: string;
  sent: string[];
  unsent: Record<string, string>;
  uncertain: string[];
}
export const EMPTY_DRAFT: Draft = { body: "", recipients: [] };

export async function sendChatDraft(
  group: string,
  draft: Draft,
  retry: boolean,
  update: (draft: Draft) => void,
) {
  const batch = draft.batch ?? crypto.randomUUID();
  let outgoing = { ...draft };
  update({ ...outgoing, busy: true, error: undefined });
  try {
    const attachments = [...(draft.attachments ?? [])];
    if (attachments.length > MAX_ATTACHMENTS) throw "一次最多发送 10 个附件。";
    if (attachments.length) {
      outgoing = { ...outgoing, attachments };
      for (const [index, attachment] of attachments.entries()) {
        const storedPath = await storeAttachment(group, attachment);
        attachments[index] = { ...attachment, storedPath };
      }
    }
    const body = [
      ...(draft.body.trim() ? [draft.body] : []),
      ...attachments.map(({ storedPath }) => `⟦附件：${storedPath}⟧`),
    ].join("\n");
    if (new TextEncoder().encode(body).length > 64 * 1024)
      throw "消息太长，请缩短文字后再发。";
    outgoing.batch = batch;
    const result = await invoke<SendResult>("constella_chat_mutate", {
      request: {
        action: "send",
        id: group,
        batch,
        body,
        ...recipientRequest(draft.recipients),
        retry,
      },
    });
    const pending = Object.entries(result.unsent);
    if (!pending.length && !result.uncertain.length) {
      update(EMPTY_DRAFT);
    } else {
      const lines = [
        result.sent.length
          ? `已发出：${result.sent.map((id) => displayNameForId(id)).join("、")}`
          : "",
        ...pending.map(
          ([name, reason]) => `未发给 ${displayNameForId(name)}：${reason}`,
        ),
        result.uncertain.length
          ? `无法确认是否已发给 ${result.uncertain.map((id) => displayNameForId(id)).join("、")}，本批次不会再次发给这些成员。`
          : "",
      ];
      update({
        ...outgoing,
        busy: false,
        canRetry: pending.length > 0,
        error: lines.filter(Boolean).join("\n"),
      });
    }
  } catch (failure) {
    update({
      ...outgoing,
      busy: false,
      error:
        typeof failure === "string"
          ? failure
          : "发送未完成，请查看群聊后重试。",
      canRetry: Boolean(outgoing.batch),
    });
  }
}

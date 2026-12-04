import { useLayoutEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { NO_GROUP_FOLDER } from "./attachments";
import type { DraftAttachment } from "./attachment-api";
import {
  AttachmentPicker,
  DraftAttachments,
  useComposerAttachments,
} from "./ComposerAttachments";
import { memberDisplayName } from "./members";
import { RecipientChips, RecipientMentions } from "./RecipientMentions";
import { useProfile } from "../profile/ProfileContext";
import type { Group } from "./types";
import {
  droppedRecipient,
  mentionAt,
  mentionChoices,
  RECIPIENT_DRAG_TYPE,
  recipientMembers,
  selectRecipient,
} from "./recipients";

export interface Draft {
  body: string;
  recipients: string[];
  attachments?: DraftAttachment[];
  batch?: string;
  busy?: boolean;
  error?: string;
  canRetry?: boolean;
}

export function SendComposer({
  group,
  draft,
  update,
  send,
  disabled,
  draggedId,
}: {
  group: Group;
  draft: Draft;
  update: (draft: Draft) => void;
  send: (retry: boolean) => void;
  disabled: boolean;
  draggedId?: string;
}) {
  const { profile } = useProfile();
  const input = useRef<HTMLTextAreaElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [mention, setMention] = useState<ReturnType<typeof mentionAt>>(null);
  const [highlight, setHighlight] = useState(0);
  const recipients = recipientMembers(group.members);
  const locked = disabled || Boolean(draft.busy);
  const editable = !locked && !draft.batch;
  const attachments = draft.attachments ?? [];
  const unavailable = !group.managed
    ? NO_GROUP_FOLDER
    : !group.attachmentFolder
      ? "群文件夹不可用，暂不支持附件。"
      : undefined;
  const attachmentInput = useComposerAttachments({
    form,
    attachments,
    editable,
    unavailable,
    onRecipientDrop: () => {
      // With the native drag-drop handler on (needed for file drops), WebKit
      // fires dragend before Tauri's drop event reaches JS, so `dragged` is
      // often already cleared. Fall back to the bot released a moment ago.
      const recent = released.current;
      const id =
        dragged?.id ??
        (recent && Date.now() - recent.at < 1500 ? recent.id : undefined);
      released.current = undefined;
      if (id) address(id);
    },
    change: (next) => update({ ...draft, attachments: next, error: undefined }),
  });
  const dragged = editable
    ? recipients.find((member) => member.id === draggedId)
    : undefined;
  const released = useRef<{ id: string; at: number }>(undefined);
  const holding = useRef<string>(undefined);
  useLayoutEffect(() => {
    if (dragged) holding.current = dragged.id;
    else if (holding.current) {
      released.current = { id: holding.current, at: Date.now() };
      holding.current = undefined;
    }
  }, [dragged]);
  const choices =
    editable && mention
      ? mentionChoices(group.members, draft.recipients, mention.query)
      : [];
  const active = choices[highlight] ?? choices[0];
  const canSend =
    editable &&
    !draft.recipients.some(
      (id) => !recipients.some((member) => member.id === id),
    ) &&
    !attachmentInput.loading &&
    (Boolean(draft.body.trim()) || attachments.length > 0) &&
    (!attachments.length || !unavailable) &&
    recipients.length > 0;

  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [draft.body]);

  function scan(body: string, cursor: number) {
    setMention(mentionAt(body, cursor));
    setHighlight(0);
  }

  function address(id: string, token?: NonNullable<typeof mention>) {
    const selected = selectRecipient(draft.recipients, group.members, id);
    const body = token
      ? draft.body.slice(0, token.start) + draft.body.slice(token.end)
      : draft.body;
    update({ ...draft, body, recipients: selected });
    input.current?.focus();
    setMention(null);
    if (token)
      requestAnimationFrame(() =>
        input.current?.setSelectionRange(token.start, token.start),
      );
  }

  const placeholder = group.archived
    ? "此群已归档"
    : group.managed
      ? `以${profile.nickname}身份输入消息…`
      : "此群仅供查看";

  return (
    <div className="constella-chat__composer-wrap">
      <DraftAttachments
        attachments={attachments}
        disabled={!editable || attachmentInput.loading}
        remove={(id) =>
          update({
            ...draft,
            attachments: attachments.filter((item) => item.id !== id),
            error: undefined,
          })
        }
      />
      <form
        ref={form}
        data-file-drag={attachmentInput.hover ? "true" : undefined}
        className="constella-chat__composer"
        data-recipient-drag={dragged ? "true" : undefined}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes("Files")) {
            event.preventDefault();
            event.dataTransfer.dropEffect =
              editable && !unavailable ? "copy" : "none";
            return;
          }
          if (
            !dragged ||
            !event.dataTransfer.types.includes(RECIPIENT_DRAG_TYPE)
          )
            return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
        }}
        onDrop={(event) => {
          if (event.dataTransfer.types.includes("Files")) {
            event.preventDefault();
            attachmentInput.addFiles(event.dataTransfer.files);
            return;
          }
          if (
            !dragged ||
            !event.dataTransfer.types.includes(RECIPIENT_DRAG_TYPE)
          )
            return;
          event.preventDefault();
          const id = droppedRecipient(event.dataTransfer, dragged.id);
          if (id) address(id);
        }}
        onSubmit={(event) => {
          event.preventDefault();
          if (canSend) send(false);
        }}
      >
        <AttachmentPicker
          addFiles={attachmentInput.addFiles}
          unavailable={unavailable}
          count={attachments.length}
          disabled={!editable || attachmentInput.loading}
        />
        <div className="constella-chat__editor">
          {dragged && (
            <span role="status">
              松开发给 {memberDisplayName(group.members, dragged.id)}
            </span>
          )}
          {draft.recipients.length > 0 && (
            <RecipientChips
              members={group.members}
              selected={draft.recipients}
              recipients={recipients}
              editable={editable}
              remove={(id) =>
                update({
                  ...draft,
                  recipients: draft.recipients.filter(
                    (recipient) => recipient !== id,
                  ),
                })
              }
            />
          )}
          <textarea
            ref={input}
            className="constella-chat__textarea"
            aria-label="消息内容"
            aria-describedby="constella-recipient-hint"
            aria-controls={
              choices.length ? "constella-mention-options" : undefined
            }
            aria-activedescendant={
              active ? `constella-mention-${active.id}` : undefined
            }
            placeholder={placeholder}
            value={draft.body}
            rows={2}
            disabled={!editable}
            onPaste={(event) => {
              if (attachmentInput.addClipboard(event.clipboardData))
                event.preventDefault();
            }}
            onBlur={() => setMention(null)}
            onChange={(event) => {
              const { value, selectionStart } = event.currentTarget;
              update({ ...draft, body: value });
              scan(value, selectionStart);
            }}
            onClick={(event) =>
              scan(draft.body, event.currentTarget.selectionStart)
            }
            onKeyUp={(event) => {
              if (
                ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
              )
                scan(draft.body, event.currentTarget.selectionStart);
            }}
            onKeyDown={(event) => {
              // WebKit reports the Enter that ends an IME composition as
              // keyCode 229 with isComposing already false.
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (mention && event.key === "Escape") {
                event.preventDefault();
                setMention(null);
              } else if (
                active &&
                (event.key === "ArrowDown" || event.key === "ArrowUp")
              ) {
                event.preventDefault();
                const index = choices.indexOf(active);
                setHighlight(
                  (index +
                    (event.key === "ArrowDown" ? 1 : choices.length - 1)) %
                    choices.length,
                );
              } else if (active && event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                address(active.id, mention ?? undefined);
              }
              // Enter is a new line; only the send button sends (owner, 2026-12-04).
            }}
          />
          <span
            id="constella-recipient-hint"
            className="constella-chat__address-hint"
          >
            {draft.recipients.length
              ? "输入 @ 添加收件人"
              : "发给全体 · 输入 @ 选择收件人"}
          </span>
          {choices.length > 0 && (
            <RecipientMentions
              members={group.members}
              choices={choices}
              active={active}
              onChoose={(id) => address(id, mention ?? undefined)}
            />
          )}
        </div>
        <button
          type="submit"
          className="constella-chat__send"
          disabled={!canSend}
          aria-label="发送"
        >
          <Send size={14} aria-hidden="true" />
        </button>
      </form>
      {unavailable && !attachmentInput.error && (
        <p className="constella-chat__attachment-hint">{unavailable}</p>
      )}
      {attachmentInput.error && (
        <p className="constella-chat__error" role="alert">
          {attachmentInput.error}
        </p>
      )}
      {draft.busy && <p role="status">发送中…</p>}
      {draft.error && (
        <p className="constella-chat__error" role="alert">
          {draft.error}
        </p>
      )}
      {draft.batch && !draft.busy && (
        <div className="constella-chat__retry">
          {draft.canRetry && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => send(true)}
            >
              重试
            </button>
          )}
          <button
            type="button"
            onClick={() => update({ body: "", recipients: [] })}
          >
            结束此批次
          </button>
        </div>
      )}
    </div>
  );
}

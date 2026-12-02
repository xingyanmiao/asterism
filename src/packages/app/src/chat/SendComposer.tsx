import { useLayoutEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { kindAccentVar, memberDisplayName } from "./members";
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
  const [mention, setMention] = useState<ReturnType<typeof mentionAt>>(null);
  const [highlight, setHighlight] = useState(0);
  const recipients = recipientMembers(group.members);
  const locked = disabled || Boolean(draft.busy);
  const editable = !locked && !draft.batch;
  const dragged = editable
    ? recipients.find((member) => member.id === draggedId)
    : undefined;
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
    !!draft.body.trim() &&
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
      <form
        className="constella-chat__composer"
        data-recipient-drag={dragged ? "true" : undefined}
        onDragOver={(event) => {
          if (
            !dragged ||
            !event.dataTransfer.types.includes(RECIPIENT_DRAG_TYPE)
          )
            return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
        }}
        onDrop={(event) => {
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
        <div className="constella-chat__editor">
          {dragged && (
            <span role="status">
              松开发给 {memberDisplayName(group.members, dragged.id)}
            </span>
          )}
          {draft.recipients.length > 0 && (
            <div
              className="constella-chat__recipient-chips"
              role="group"
              aria-label="收件人"
            >
              {draft.recipients.map((id) => {
                const exists = recipients.some((member) => member.id === id);
                const displayName = memberDisplayName(group.members, id);
                const name = exists ? displayName : `${displayName}（已离群）`;
                return (
                  <button
                    key={id}
                    type="button"
                    disabled={!editable}
                    aria-label={`移除收件人 ${name}`}
                    onClick={() =>
                      update({
                        ...draft,
                        recipients: draft.recipients.filter(
                          (recipient) => recipient !== id,
                        ),
                      })
                    }
                  >
                    → {name} ×
                  </button>
                );
              })}
            </div>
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
              if (event.nativeEvent.isComposing) return;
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
              } else if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                if (canSend) send(false);
              }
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
            <ul
              className="constella-chat__mentions"
              id="constella-mention-options"
              role="listbox"
              aria-label="选择收件人"
            >
              {choices.map((member) => (
                <li
                  key={member.id}
                  id={`constella-mention-${member.id}`}
                  role="option"
                  aria-selected={member === active}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => address(member.id, mention ?? undefined)}
                >
                  <span
                    className="constella-chat__to-dot"
                    style={{ background: kindAccentVar(member.kind) }}
                    aria-hidden="true"
                  />
                  <span>{memberDisplayName(group.members, member.id)}</span>
                </li>
              ))}
            </ul>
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

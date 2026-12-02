import { Send } from "lucide-react";
import type { Group } from "./types";

export interface Draft {
  body: string;
  recipient: string;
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
}: {
  group: Group;
  draft: Draft;
  update: (draft: Draft) => void;
  send: (retry: boolean) => void;
  disabled: boolean;
}) {
  const recipients = group.members.filter((member) => !member.isMe);
  const locked = disabled || Boolean(draft.busy);
  const missing =
    draft.recipient !== "" &&
    !recipients.some((member) => member.id === draft.recipient);
  const canSend =
    !locked &&
    !missing &&
    !draft.batch &&
    !!draft.body.trim() &&
    recipients.length > 0;
  const placeholder = group.archived
    ? "此群已归档"
    : group.managed
      ? "以星衍身份输入消息…"
      : "此群仅供查看";

  return (
    <div className="constella-chat__composer-wrap">
      <form
        className="constella-chat__composer"
        onSubmit={(event) => {
          event.preventDefault();
          if (canSend) send(false);
        }}
      >
        <select
          className="constella-chat__to-btn"
          aria-label="收件人"
          value={draft.recipient}
          disabled={locked || Boolean(draft.batch)}
          onChange={(event) =>
            update({ ...draft, recipient: event.target.value })
          }
        >
          <option value="">全体</option>
          {missing && <option value={draft.recipient}>收件人已离群</option>}
          {recipients.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name}
            </option>
          ))}
        </select>
        <textarea
          className="constella-chat__textarea"
          aria-label="消息内容"
          placeholder={placeholder}
          value={draft.body}
          rows={2}
          disabled={locked || Boolean(draft.batch)}
          onChange={(event) => update({ ...draft, body: event.target.value })}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              if (canSend) send(false);
            }
          }}
        />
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
            onClick={() => update({ body: "", recipient: "" })}
          >
            结束此批次
          </button>
        </div>
      )}
    </div>
  );
}

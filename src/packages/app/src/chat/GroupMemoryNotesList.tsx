import { Sparkles, Trash2 } from "lucide-react";
import { PROFILE_LIMITS, type MemoryNote } from "../profile/api";
import { formatGroupNoteTime } from "./group-info-helpers";
import { displayNameForId, inferBotKind } from "./members";

function noteAuthorAccent(memberId: string): string {
  if (memberId === "xingyan" || memberId === "星衍") {
    return "var(--chat-brand)";
  }
  switch (inferBotKind(memberId)) {
    case "claude":
      return "var(--chat-claude)";
    case "codex":
      return "var(--chat-codex)";
    case "gemini":
      return "var(--chat-gemini)";
    case "cursor":
      return "var(--chat-cursor)";
    default:
      return "var(--chat-other)";
  }
}

export interface GroupMemoryNotesListProps {
  notes: readonly MemoryNote[];
  confirmDeleteId: string | null;
  deletingNoteId: string | null;
  deleteError: string | null;
  onRequestDelete: (noteId: string) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (noteId: string) => void;
}

export function GroupMemoryNotesList({
  notes,
  confirmDeleteId,
  deletingNoteId,
  deleteError,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
}: GroupMemoryNotesListProps) {
  return (
    <div className="constella-info__notes-wrap">
      <div className="constella-info__label-row">
        <div className="constella-info__sub-title-row">
          <Sparkles size={13} aria-hidden="true" />
          <h3 className="constella-info__label">AI 记下的</h3>
        </div>
        <span className="constella-info__count">
          {notes.length}/{PROFILE_LIMITS.notesKept} 条
        </span>
      </div>

      {deleteError ? (
        <p className="constella-info__error" role="alert">
          {deleteError}
        </p>
      ) : null}

      {notes.length === 0 ? (
        <div className="constella-info__empty-box">
          AI 还没有为这个群记下笔记。群里有重要决定、偏好或文件位置时，AI
          会自动记在这里。
        </div>
      ) : (
        <ul className="constella-info__notes">
          {notes.map((note) => {
            const confirming = confirmDeleteId === note.id;
            const deleting = deletingNoteId === note.id;
            const authorName = displayNameForId(note.by);
            return (
              <li
                key={note.id}
                className="constella-info__note"
                data-confirming={confirming ? "true" : "false"}
              >
                <div className="constella-info__note-head">
                  <div className="constella-info__note-meta">
                    <span
                      className="constella-info__note-dot"
                      style={{ background: noteAuthorAccent(note.by) }}
                      aria-hidden="true"
                    />
                    <span className="constella-info__note-author">
                      {authorName}
                    </span>
                    <time
                      className="constella-info__note-time"
                      dateTime={note.at}
                      title={note.at}
                    >
                      {formatGroupNoteTime(note.at)}
                    </time>
                  </div>
                  {!confirming ? (
                    <button
                      type="button"
                      className="constella-info__icon-btn constella-info__icon-btn--danger"
                      aria-label={`删除 ${authorName} 记下的这条记忆`}
                      title="删除"
                      disabled={Boolean(deletingNoteId)}
                      onClick={() => onRequestDelete(note.id)}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
                <p className="constella-info__note-text">{note.text}</p>
                {confirming ? (
                  <div
                    className="constella-info__confirm"
                    role="alertdialog"
                    aria-label="确认删除记忆"
                  >
                    <span>确定删除这条记录？</span>
                    <div className="constella-info__confirm-actions">
                      <button
                        type="button"
                        className="constella-info__btn constella-info__btn--ghost"
                        disabled={deleting}
                        onClick={onCancelDelete}
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        className="constella-info__btn constella-info__btn--danger"
                        disabled={deleting}
                        onClick={() => onConfirmDelete(note.id)}
                      >
                        {deleting ? "删除中…" : "确认删除"}
                      </button>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

import { isTauri } from "@tauri-apps/api/core";
import { AlertCircle, BookOpen, Check } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  deleteGroupMemoryNote,
  getGroupMemory,
  PROFILE_LIMITS,
  saveGroupMemory,
  type GroupMemory,
} from "../profile/api";
import { countChars, formatErrorMessage } from "../profile/avatar";
import { GroupMemoryNotesList } from "./GroupMemoryNotesList";
import {
  orderGroupMemoryNotes,
  resolveGroupMemorySource,
} from "./group-info-helpers";
import type { Group } from "./types";

export function GroupInfoMemorySection({ group }: { group: Group }) {
  const memoryId = useId();
  const source = useMemo(
    () => resolveGroupMemorySource(group, { inTauri: isTauri() }),
    [group],
  );

  const [memory, setMemory] = useState<GroupMemory | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingNoteId, setDeletingNoteId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const reqSeq = useRef(0);
  const groupIdRef = useRef(group.id);
  groupIdRef.current = group.id;
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  const loadMemory = useCallback(async (groupId: string) => {
    const seq = ++reqSeq.current;
    setLoading(true);
    setLoadError(null);
    setSaving(false);
    setSaveError(null);
    setSaved(false);
    setConfirmDeleteId(null);
    setDeletingNoteId(null);
    setDeleteError(null);
    try {
      const data = await getGroupMemory(groupId);
      if (seq !== reqSeq.current) return;
      setMemory(data);
      setDraft(data.text);
      setDirty(false);
    } catch (failure) {
      if (seq !== reqSeq.current) return;
      setMemory(null);
      setDraft("");
      setDirty(false);
      setLoadError(formatErrorMessage(failure, "暂时无法读取本群记忆。"));
    } finally {
      if (seq === reqSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (source.kind !== "ready") {
      reqSeq.current += 1;
      setMemory(null);
      setLoading(false);
      setLoadError(null);
      setDraft("");
      setDirty(false);
      return;
    }
    void loadMemory(source.groupId);
    return () => {
      reqSeq.current += 1;
    };
  }, [source, loadMemory]);

  const chars = countChars(draft);
  const overLimit = chars > PROFILE_LIMITS.groupMemory;

  async function handleSave(event?: FormEvent) {
    event?.preventDefault();
    if (source.kind !== "ready" || saving || overLimit) return;
    const targetId = source.groupId;
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    try {
      const updated = await saveGroupMemory(targetId, draft);
      if (targetId !== groupIdRef.current) return;
      setMemory(updated);
      setDraft(updated.text);
      setDirty(false);
      setSaved(true);
    } catch (failure) {
      if (targetId !== groupIdRef.current) return;
      setSaveError(
        formatErrorMessage(failure, "保存群聊记忆失败，请稍后重试。"),
      );
    } finally {
      if (targetId === groupIdRef.current) setSaving(false);
    }
  }

  async function handleConfirmDelete(noteId: string) {
    if (source.kind !== "ready" || deletingNoteId) return;
    const targetId = source.groupId;
    setDeletingNoteId(noteId);
    setDeleteError(null);
    try {
      const updated = await deleteGroupMemoryNote(targetId, noteId);
      if (targetId !== groupIdRef.current) return;
      setMemory(updated);
      if (!dirtyRef.current) setDraft(updated.text);
      setConfirmDeleteId(null);
    } catch (failure) {
      if (targetId !== groupIdRef.current) return;
      setDeleteError(formatErrorMessage(failure, "删除笔记失败，请稍后重试。"));
    } finally {
      if (targetId === groupIdRef.current) setDeletingNoteId(null);
    }
  }

  const displayNotes = useMemo(
    () => orderGroupMemoryNotes(memory?.notes ?? []),
    [memory?.notes],
  );

  return (
    <section
      className="constella-info__card"
      aria-labelledby="constella-info-memory-title"
    >
      <div className="constella-info__card-head">
        <div className="constella-info__card-title-row">
          <BookOpen size={15} aria-hidden="true" />
          <h2
            id="constella-info-memory-title"
            className="constella-info__card-title"
          >
            群记忆
          </h2>
        </div>
      </div>

      <p className="constella-info__desc">
        群里被叫醒的 AI
        都会读到这里。临时拉进来的成员不用翻聊天记录，也能知道前情。
      </p>

      {source.kind !== "ready" ? (
        <p className="constella-info__muted">{source.reason}</p>
      ) : loading ? (
        <p className="constella-info__muted" role="status">
          正在读取本群记忆…
        </p>
      ) : loadError ? (
        <div className="constella-info__callout" role="alert">
          <div className="constella-info__callout-body">
            <AlertCircle size={14} aria-hidden="true" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            className="constella-info__btn constella-info__btn--ghost"
            onClick={() => void loadMemory(source.groupId)}
          >
            重试
          </button>
        </div>
      ) : (
        <div className="constella-info__memory-body">
          <form
            className="constella-info__field"
            onSubmit={(event) => void handleSave(event)}
          >
            <div className="constella-info__label-row">
              <label className="constella-info__label" htmlFor={memoryId}>
                你写的
              </label>
              <span
                className="constella-info__count"
                data-over={overLimit ? "true" : "false"}
              >
                {chars}/{PROFILE_LIMITS.groupMemory}
              </span>
            </div>
            <textarea
              id={memoryId}
              className="constella-info__textarea"
              rows={4}
              value={draft}
              placeholder="写这个群的背景、分工约定、重要路径或注意事项…"
              onChange={(event) => {
                setDraft(event.target.value);
                setDirty(true);
                setSaved(false);
                setSaveError(null);
              }}
              onKeyDown={(event) => {
                if (
                  (event.metaKey || event.ctrlKey) &&
                  (event.key === "Enter" || event.key.toLowerCase() === "s")
                ) {
                  event.preventDefault();
                  void handleSave();
                }
              }}
            />
            {overLimit ? (
              <p className="constella-info__error">
                已超出 {PROFILE_LIMITS.groupMemory} 字上限，请精简后再保存。
              </p>
            ) : null}
            <div className="constella-info__actions">
              <button
                type="submit"
                className="constella-info__btn constella-info__btn--primary"
                disabled={saving || overLimit}
              >
                {saving ? "保存中…" : "保存"}
              </button>
              {saved ? (
                <span className="constella-info__ok" role="status">
                  <Check size={13} aria-hidden="true" />
                  <span>已保存</span>
                </span>
              ) : null}
              {saveError ? (
                <span className="constella-info__error" role="alert">
                  {saveError}
                </span>
              ) : null}
            </div>
          </form>

          <GroupMemoryNotesList
            notes={displayNotes}
            confirmDeleteId={confirmDeleteId}
            deletingNoteId={deletingNoteId}
            deleteError={deleteError}
            onRequestDelete={(noteId) => {
              setConfirmDeleteId(noteId);
              setDeleteError(null);
            }}
            onCancelDelete={() => setConfirmDeleteId(null)}
            onConfirmDelete={(noteId) => void handleConfirmDelete(noteId)}
          />
        </div>
      )}
    </section>
  );
}

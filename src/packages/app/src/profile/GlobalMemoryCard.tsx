import { AlertCircle, Check, FileText } from "lucide-react";
import { useEffect, useId, useState, type FormEvent } from "react";
import { PROFILE_LIMITS, saveGlobalMemory, type Profile } from "./api";
import { countChars, formatErrorMessage } from "./avatar";

export interface GlobalMemoryCardProps {
  globalMemory: string;
  onApplyProfile: (next: Profile) => void;
}

export function GlobalMemoryCard({
  globalMemory,
  onApplyProfile,
}: GlobalMemoryCardProps) {
  const globalMemoryId = useId();
  const [draft, setDraft] = useState(globalMemory);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!dirty) {
      setDraft(globalMemory);
    }
  }, [globalMemory, dirty]);

  const chars = countChars(draft);
  const overLimit = chars > PROFILE_LIMITS.globalMemory;

  async function handleSave(event?: FormEvent) {
    event?.preventDefault();
    if (saving || overLimit) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const updated = await saveGlobalMemory(draft);
      onApplyProfile(updated);
      setDraft(updated.globalMemory);
      setDirty(false);
      setSaved(true);
    } catch (failure) {
      setError(formatErrorMessage(failure, "保存总记忆失败，请稍后重试。"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="constella-profile__card"
      aria-labelledby="profile-section-global-memory"
    >
      <div className="constella-profile__card-head">
        <div className="constella-profile__card-title-row">
          <FileText size={16} aria-hidden="true" />
          <h2
            id="profile-section-global-memory"
            className="constella-profile__card-title"
          >
            总记忆
          </h2>
        </div>
        <span
          className="constella-profile__counter"
          data-over={overLimit ? "true" : "false"}
        >
          {chars}/{PROFILE_LIMITS.globalMemory}
        </span>
      </div>

      <p className="constella-profile__desc">
        写你的大背景：在做什么、习惯、偏好。主管 Claude
        每次被叫醒都会读到。不要写密码、密钥。
      </p>

      <form
        className="constella-profile__form"
        onSubmit={(event) => void handleSave(event)}
      >
        <label className="constella-profile__sr-only" htmlFor={globalMemoryId}>
          总记忆内容
        </label>
        <textarea
          id={globalMemoryId}
          className="constella-profile__textarea constella-profile__textarea--lg"
          rows={8}
          value={draft}
          placeholder="例如：正在做的项目、偏好的沟通风格、常用的工作约定…"
          onChange={(event) => {
            setDraft(event.target.value);
            setDirty(true);
            setSaved(false);
            setError(null);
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
          <p className="constella-profile__hint constella-profile__hint--danger">
            已超出 {PROFILE_LIMITS.globalMemory} 字上限，请精简后再保存。
          </p>
        ) : null}

        <div className="constella-profile__actions">
          <button
            type="submit"
            className="constella-profile__btn constella-profile__btn--primary"
            disabled={saving || overLimit}
          >
            {saving ? "保存中…" : "保存"}
          </button>
          {saved ? (
            <span className="constella-profile__ok" role="status">
              <Check size={14} aria-hidden="true" />
              <span>已保存</span>
            </span>
          ) : null}
          {error ? (
            <span className="constella-profile__error" role="alert">
              <AlertCircle size={14} aria-hidden="true" />
              <span>{error}</span>
            </span>
          ) : null}
        </div>
      </form>
    </section>
  );
}

import { AlertCircle, Check, RotateCcw, Upload, User } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  PROFILE_LIMITS,
  saveProfile,
  setAvatar,
  type Gender,
  type Profile,
} from "./api";
import { countChars, formatErrorMessage, prepareAvatarBase64 } from "./avatar";
import { UserAvatar } from "./UserAvatar";

const GENDER_OPTIONS: ReadonlyArray<{ value: Gender; label: string }> = [
  { value: "unset", label: "不填" },
  { value: "male", label: "男" },
  { value: "female", label: "女" },
  { value: "other", label: "其他" },
];

export interface ProfileBasicCardProps {
  profile: Profile;
  onApplyProfile: (next: Profile) => void;
}

export function ProfileBasicCard({
  profile,
  onApplyProfile,
}: ProfileBasicCardProps) {
  const nicknameId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [nicknameDraft, setNicknameDraft] = useState(profile.nickname);
  const [genderDraft, setGenderDraft] = useState<Gender>(profile.gender);
  const [profileDirty, setProfileDirty] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarNotice, setAvatarNotice] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  useEffect(() => {
    if (!profileDirty) {
      setNicknameDraft(profile.nickname);
      setGenderDraft(profile.gender);
    }
  }, [profile.nickname, profile.gender, profileDirty]);

  async function handleAvatarFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || avatarBusy) return;

    setAvatarBusy(true);
    setAvatarError(null);
    setAvatarNotice(null);
    try {
      const base64 = await prepareAvatarBase64(file);
      const updated = await setAvatar(base64);
      onApplyProfile(updated);
      setAvatarNotice("头像已更新");
    } catch (failure) {
      setAvatarError(formatErrorMessage(failure, "更换头像失败，请稍后重试。"));
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handleResetAvatar() {
    if (avatarBusy || !profile.avatarDataUrl) return;
    setAvatarBusy(true);
    setAvatarError(null);
    setAvatarNotice(null);
    try {
      const updated = await setAvatar(null);
      onApplyProfile(updated);
      setAvatarNotice("已恢复默认头像");
    } catch (failure) {
      setAvatarError(
        formatErrorMessage(failure, "恢复默认头像失败，请稍后重试。"),
      );
    } finally {
      setAvatarBusy(false);
    }
  }

  const trimmedNickname = nicknameDraft.trim();
  const nicknameChars = countChars(nicknameDraft);
  const nicknameOverLimit = nicknameChars > PROFILE_LIMITS.nickname;
  const nicknameEmpty = trimmedNickname.length === 0;

  async function handleSaveProfile(event?: FormEvent) {
    event?.preventDefault();
    if (profileSaving || nicknameEmpty || nicknameOverLimit) return;
    setProfileSaving(true);
    setProfileError(null);
    setProfileSaved(false);
    try {
      const updated = await saveProfile(trimmedNickname, genderDraft);
      onApplyProfile(updated);
      setNicknameDraft(updated.nickname);
      setGenderDraft(updated.gender);
      setProfileDirty(false);
      setProfileSaved(true);
    } catch (failure) {
      setProfileError(
        formatErrorMessage(failure, "保存资料失败，请稍后重试。"),
      );
    } finally {
      setProfileSaving(false);
    }
  }

  return (
    <section
      className="constella-profile__card"
      aria-labelledby="profile-section-basic"
    >
      <div className="constella-profile__card-head">
        <div className="constella-profile__card-title-row">
          <User size={16} aria-hidden="true" />
          <h2
            id="profile-section-basic"
            className="constella-profile__card-title"
          >
            资料
          </h2>
        </div>
      </div>

      <div className="constella-profile__avatar-block">
        <UserAvatar
          nickname={nicknameDraft || profile.nickname}
          avatarDataUrl={profile.avatarDataUrl}
          size={72}
          className="constella-profile__avatar-preview"
          decorative={false}
        />
        <div className="constella-profile__avatar-controls">
          <div className="constella-profile__avatar-actions">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="constella-profile__file-input"
              onChange={(event) => void handleAvatarFileChange(event)}
            />
            <button
              type="button"
              className="constella-profile__btn constella-profile__btn--secondary"
              disabled={avatarBusy}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={14} aria-hidden="true" />
              <span>{avatarBusy ? "处理中…" : "更换"}</span>
            </button>
            <button
              type="button"
              className="constella-profile__btn constella-profile__btn--ghost"
              disabled={avatarBusy || !profile.avatarDataUrl}
              onClick={() => void handleResetAvatar()}
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>恢复默认</span>
            </button>
          </div>
          <p className="constella-profile__hint">
            支持 PNG、JPG、WebP，原图不超过 10 MB，自动居中裁成正方形并缩放到
            256×256。
          </p>
          {avatarNotice ? (
            <p className="constella-profile__ok" role="status">
              <Check size={14} aria-hidden="true" />
              <span>{avatarNotice}</span>
            </p>
          ) : null}
          {avatarError ? (
            <p className="constella-profile__error" role="alert">
              <AlertCircle size={14} aria-hidden="true" />
              <span>{avatarError}</span>
            </p>
          ) : null}
        </div>
      </div>

      <form
        className="constella-profile__form"
        onSubmit={(event) => void handleSaveProfile(event)}
      >
        <div className="constella-profile__field">
          <div className="constella-profile__label-row">
            <label className="constella-profile__label" htmlFor={nicknameId}>
              昵称
            </label>
            <span
              className="constella-profile__counter"
              data-over={nicknameOverLimit ? "true" : "false"}
            >
              {nicknameChars}/{PROFILE_LIMITS.nickname}
            </span>
          </div>
          <input
            id={nicknameId}
            type="text"
            className="constella-profile__input"
            value={nicknameDraft}
            maxLength={PROFILE_LIMITS.nickname}
            placeholder="星衍"
            onChange={(event) => {
              setNicknameDraft(event.target.value);
              setProfileDirty(true);
              setProfileSaved(false);
              setProfileError(null);
            }}
          />
          {nicknameEmpty ? (
            <p className="constella-profile__hint constella-profile__hint--warn">
              昵称不能为空。
            </p>
          ) : nicknameOverLimit ? (
            <p className="constella-profile__hint constella-profile__hint--danger">
              昵称最多 {PROFILE_LIMITS.nickname} 字。
            </p>
          ) : null}
        </div>

        <div className="constella-profile__field">
          <span className="constella-profile__label">性别</span>
          <div
            className="constella-profile__seg"
            role="radiogroup"
            aria-label="性别"
          >
            {GENDER_OPTIONS.map((option) => {
              const active = genderDraft === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className="constella-profile__seg-btn"
                  data-active={active ? "true" : "false"}
                  onClick={() => {
                    setGenderDraft(option.value);
                    setProfileDirty(true);
                    setProfileSaved(false);
                    setProfileError(null);
                  }}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          <p className="constella-profile__hint">
            只用来决定 AI 提到你时用他、她，还是直接叫名字。
          </p>
        </div>

        <div className="constella-profile__actions">
          <button
            type="submit"
            className="constella-profile__btn constella-profile__btn--primary"
            disabled={profileSaving || nicknameEmpty || nicknameOverLimit}
          >
            {profileSaving ? "保存中…" : "保存"}
          </button>
          {profileSaved ? (
            <span className="constella-profile__ok" role="status">
              <Check size={14} aria-hidden="true" />
              <span>已保存</span>
            </span>
          ) : null}
          {profileError ? (
            <span className="constella-profile__error" role="alert">
              <AlertCircle size={14} aria-hidden="true" />
              <span>{profileError}</span>
            </span>
          ) : null}
        </div>
      </form>
    </section>
  );
}

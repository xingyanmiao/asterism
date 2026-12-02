import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  AlertCircle,
  Check,
  FileText,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  User,
  Users,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { displayNameForId, inferBotKind } from "../chat/members";
import type { Group } from "../chat/types";
import {
  deleteGroupMemoryNote,
  getGroupMemory,
  PROFILE_LIMITS,
  saveGlobalMemory,
  saveGroupMemory,
  saveProfile,
  setAvatar,
  type Gender,
  type GroupMemory,
} from "./api";
import {
  countChars,
  formatErrorMessage,
  prepareAvatarBase64,
} from "./avatar";
import { useProfile } from "./ProfileContext";
import { UserAvatar } from "./UserAvatar";
import "./profile.css";

const LAST_GROUP_KEY = "constella.chat.lastGroup";
const EMPTY_GROUPS: readonly Group[] = [];

const GENDER_OPTIONS: ReadonlyArray<{ value: Gender; label: string }> = [
  { value: "unset", label: "不填" },
  { value: "male", label: "男" },
  { value: "female", label: "女" },
  { value: "other", label: "其他" },
];

interface ChatSnapshotGroups {
  groups: Group[];
  activeGroupId: string | null;
}

export interface ProfilePageProps {
  dark?: boolean;
  groups?: readonly Group[];
  currentGroupId?: string | null;
  className?: string;
}

function ConstellaMark() {
  return (
    <svg
      className="constella-profile__brand-mark"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M8 1.5L9.55 6.45L14.5 8L9.55 9.55L8 14.5L6.45 9.55L1.5 8L6.45 6.45L8 1.5Z"
        fill="currentColor"
      />
    </svg>
  );
}

function readRememberedGroupId(): string | null {
  try {
    return localStorage.getItem(LAST_GROUP_KEY);
  } catch {
    return null;
  }
}

function pickDefaultGroupId(
  groups: readonly Group[],
  currentGroupId: string | null | undefined,
): string {
  if (groups.length === 0) return "";
  if (currentGroupId && groups.some((g) => g.id === currentGroupId)) {
    return currentGroupId;
  }
  const remembered = readRememberedGroupId();
  if (remembered && groups.some((g) => g.id === remembered)) {
    return remembered;
  }
  const firstActive = groups.find((g) => !g.archived);
  return firstActive?.id ?? groups[0]?.id ?? "";
}

function formatNoteTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const now = new Date();
  const startOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round(
    (startOfDay(now) - startOfDay(date)) / 86_400_000,
  );
  const time = date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  if (diffDays === 0) return `今天 ${time}`;
  if (diffDays === 1) return `昨天 ${time}`;
  if (date.getFullYear() === now.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日 ${time}`;
  }
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${time}`;
}

function noteAuthorAccent(memberId: string): string {
  if (memberId === "xingyan" || memberId === "星衍") {
    return "var(--prof-brand)";
  }
  const kind = inferBotKind(memberId);
  switch (kind) {
    case "claude":
      return "var(--prof-claude)";
    case "codex":
      return "var(--prof-codex)";
    case "gemini":
      return "var(--prof-gemini)";
    case "cursor":
      return "var(--prof-cursor)";
    case "opencode":
      return "var(--prof-opencode)";
    default:
      return "var(--prof-muted)";
  }
}

export function ProfilePage({
  dark = false,
  groups: propGroups = [],
  currentGroupId,
  className,
}: ProfilePageProps) {
  const {
    profile,
    loading: profileLoading,
    error: profileLoadError,
    refresh: refreshProfile,
    applyProfile,
  } = useProfile();

  const nicknameId = useId();
  const globalMemoryId = useId();
  const groupSelectId = useId();
  const groupMemoryId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── 1. 资料表单状态 ──────────────────────────────────────────────────────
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

  // ── 2. 总记忆状态 ────────────────────────────────────────────────────────
  const [globalDraft, setGlobalDraft] = useState(profile.globalMemory);
  const [globalDirty, setGlobalDirty] = useState(false);
  const [globalSaving, setGlobalSaving] = useState(false);
  const [globalSaved, setGlobalSaved] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  useEffect(() => {
    if (!globalDirty) {
      setGlobalDraft(profile.globalMemory);
    }
  }, [profile.globalMemory, globalDirty]);

  // ── 3. 群列表与群聊记忆状态 ──────────────────────────────────────────────
  const [fallbackSnapshot, setFallbackSnapshot] =
    useState<ChatSnapshotGroups | null>(null);
  const [groupsLoading, setGroupsLoading] = useState(false);
  const [groupsError, setGroupsError] = useState<string | null>(null);

  const fetchFallbackGroups = useCallback(async () => {
    if (!isTauri()) return;
    setGroupsLoading(true);
    setGroupsError(null);
    try {
      const data = await invoke<ChatSnapshotGroups>("constella_chat_snapshot", {
        selected: readRememberedGroupId(),
      });
      setFallbackSnapshot(data);
    } catch (failure) {
      setGroupsError(formatErrorMessage(failure, "暂时无法读取群列表。"));
    } finally {
      setGroupsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (propGroups.length === 0 && !fallbackSnapshot) {
      void fetchFallbackGroups();
    }
  }, [propGroups.length, fallbackSnapshot, fetchFallbackGroups]);

  const groups =
    propGroups.length > 0 ? propGroups : (fallbackSnapshot?.groups ?? EMPTY_GROUPS);
  const effectiveCurrentGroupId =
    currentGroupId ?? fallbackSnapshot?.activeGroupId ?? null;

  const activeGroups = useMemo(
    () => groups.filter((g) => !g.archived),
    [groups],
  );
  const archivedGroups = useMemo(
    () => groups.filter((g) => g.archived),
    [groups],
  );

  const [selectedGroupId, setSelectedGroupId] = useState<string>(() =>
    pickDefaultGroupId(groups, effectiveCurrentGroupId),
  );

  useEffect(() => {
    if (groups.length === 0) return;
    setSelectedGroupId((current) => {
      if (current && groups.some((g) => g.id === current)) return current;
      return pickDefaultGroupId(groups, effectiveCurrentGroupId);
    });
  }, [groups, effectiveCurrentGroupId]);

  const [groupMemory, setGroupMemory] = useState<GroupMemory | null>(null);
  const [groupLoading, setGroupLoading] = useState(false);
  const [groupLoadError, setGroupLoadError] = useState<string | null>(null);
  const [groupTextDraft, setGroupTextDraft] = useState("");
  const [groupTextDirty, setGroupTextDirty] = useState(false);
  const [groupSaving, setGroupSaving] = useState(false);
  const [groupSaved, setGroupSaved] = useState(false);
  const [groupSaveError, setGroupSaveError] = useState<string | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingNoteId, setDeletingNoteId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const groupReqSeq = useRef(0);
  const selectedGroupIdRef = useRef(selectedGroupId);
  selectedGroupIdRef.current = selectedGroupId;
  const groupTextDirtyRef = useRef(false);
  groupTextDirtyRef.current = groupTextDirty;

  const loadGroupMemory = useCallback(async (groupId: string) => {
    if (!groupId) {
      setGroupMemory(null);
      setGroupLoadError(null);
      setGroupLoading(false);
      return;
    }
    const seq = ++groupReqSeq.current;
    setGroupLoading(true);
    setGroupLoadError(null);
    setGroupSaving(false);
    setGroupSaveError(null);
    setGroupSaved(false);
    setConfirmDeleteId(null);
    setDeletingNoteId(null);
    setDeleteError(null);

    if (!isTauri()) {
      setGroupLoading(false);
      setGroupMemory(null);
      setGroupLoadError("当前不在星汇桌面环境中，无法读取群聊记忆。");
      return;
    }

    try {
      const data = await getGroupMemory(groupId);
      if (seq !== groupReqSeq.current) return;
      setGroupMemory(data);
      setGroupTextDraft(data.text);
      setGroupTextDirty(false);
      setGroupLoadError(null);
    } catch (failure) {
      if (seq !== groupReqSeq.current) return;
      setGroupMemory(null);
      setGroupTextDraft("");
      setGroupTextDirty(false);
      setGroupLoadError(formatErrorMessage(failure, "暂时无法读取本群记忆。"));
    } finally {
      if (seq === groupReqSeq.current) {
        setGroupLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadGroupMemory(selectedGroupId);
    return () => {
      groupReqSeq.current += 1;
    };
  }, [selectedGroupId, loadGroupMemory]);

  // ── 头像操作 ─────────────────────────────────────────────────────────────
  const handleAvatarFileChange = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || avatarBusy) return;

    setAvatarBusy(true);
    setAvatarError(null);
    setAvatarNotice(null);
    try {
      const base64 = await prepareAvatarBase64(file);
      const updated = await setAvatar(base64);
      applyProfile(updated);
      setAvatarNotice("头像已更新");
    } catch (failure) {
      setAvatarError(formatErrorMessage(failure, "更换头像失败，请稍后重试。"));
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleResetAvatar = async () => {
    if (avatarBusy || !profile.avatarDataUrl) return;
    setAvatarBusy(true);
    setAvatarError(null);
    setAvatarNotice(null);
    try {
      const updated = await setAvatar(null);
      applyProfile(updated);
      setAvatarNotice("已恢复默认头像");
    } catch (failure) {
      setAvatarError(
        formatErrorMessage(failure, "恢复默认头像失败，请稍后重试。"),
      );
    } finally {
      setAvatarBusy(false);
    }
  };

  // ── 保存资料 ─────────────────────────────────────────────────────────────
  const trimmedNickname = nicknameDraft.trim();
  const nicknameChars = countChars(nicknameDraft);
  const nicknameOverLimit = nicknameChars > PROFILE_LIMITS.nickname;
  const nicknameEmpty = trimmedNickname.length === 0;

  const handleSaveProfile = async (event?: FormEvent) => {
    event?.preventDefault();
    if (profileSaving || nicknameEmpty || nicknameOverLimit) return;
    setProfileSaving(true);
    setProfileError(null);
    setProfileSaved(false);
    try {
      const updated = await saveProfile(trimmedNickname, genderDraft);
      applyProfile(updated);
      setNicknameDraft(updated.nickname);
      setGenderDraft(updated.gender);
      setProfileDirty(false);
      setProfileSaved(true);
    } catch (failure) {
      setProfileError(formatErrorMessage(failure, "保存资料失败，请稍后重试。"));
    } finally {
      setProfileSaving(false);
    }
  };

  // ── 保存总记忆 ───────────────────────────────────────────────────────────
  const globalChars = countChars(globalDraft);
  const globalOverLimit = globalChars > PROFILE_LIMITS.globalMemory;

  const handleSaveGlobalMemory = async (event?: FormEvent) => {
    event?.preventDefault();
    if (globalSaving || globalOverLimit) return;
    setGlobalSaving(true);
    setGlobalError(null);
    setGlobalSaved(false);
    try {
      const updated = await saveGlobalMemory(globalDraft);
      applyProfile(updated);
      setGlobalDraft(updated.globalMemory);
      setGlobalDirty(false);
      setGlobalSaved(true);
    } catch (failure) {
      setGlobalError(
        formatErrorMessage(failure, "保存总记忆失败，请稍后重试。"),
      );
    } finally {
      setGlobalSaving(false);
    }
  };

  // ── 保存群聊记忆（你写的） ───────────────────────────────────────────────
  const groupTextChars = countChars(groupTextDraft);
  const groupTextOverLimit = groupTextChars > PROFILE_LIMITS.groupMemory;

  const handleSaveGroupMemory = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!selectedGroupId || groupSaving || groupTextOverLimit) return;
    const targetGroupId = selectedGroupId;
    setGroupSaving(true);
    setGroupSaveError(null);
    setGroupSaved(false);
    try {
      const updated = await saveGroupMemory(targetGroupId, groupTextDraft);
      if (targetGroupId !== selectedGroupIdRef.current) return;
      setGroupMemory(updated);
      setGroupTextDraft(updated.text);
      setGroupTextDirty(false);
      setGroupSaved(true);
    } catch (failure) {
      if (targetGroupId !== selectedGroupIdRef.current) return;
      setGroupSaveError(
        formatErrorMessage(failure, "保存群聊记忆失败，请稍后重试。"),
      );
    } finally {
      if (targetGroupId === selectedGroupIdRef.current) {
        setGroupSaving(false);
      }
    }
  };

  // ── 删除 AI 笔记 ─────────────────────────────────────────────────────────
  const handleConfirmDeleteNote = async (noteId: string) => {
    if (!selectedGroupId || deletingNoteId) return;
    const targetGroupId = selectedGroupId;
    setDeletingNoteId(noteId);
    setDeleteError(null);
    try {
      const updated = await deleteGroupMemoryNote(targetGroupId, noteId);
      if (targetGroupId !== selectedGroupIdRef.current) return;
      setGroupMemory(updated);
      if (!groupTextDirtyRef.current) {
        setGroupTextDraft(updated.text);
      }
      setConfirmDeleteId(null);
    } catch (failure) {
      if (targetGroupId !== selectedGroupIdRef.current) return;
      setDeleteError(
        formatErrorMessage(failure, "删除笔记失败，请稍后重试。"),
      );
    } finally {
      if (targetGroupId === selectedGroupIdRef.current) {
        setDeletingNoteId(null);
      }
    }
  };

  const displayNotes = useMemo(() => {
    const list = groupMemory?.notes ?? [];
    return [...list].reverse();
  }, [groupMemory?.notes]);

  const rootClass = [
    "constella-profile",
    dark ? "constella-profile--dark" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={rootClass} data-slot="profile-page">
      <header className="constella-profile__header">
        <div className="constella-profile__header-left">
          <ConstellaMark />
          <h1 className="constella-profile__header-title">个人中心</h1>
        </div>
        {profileLoading ? (
          <span className="constella-profile__header-status" role="status">
            正在读取资料…
          </span>
        ) : null}
      </header>

      <div className="constella-profile__scroll">
        <div className="constella-profile__content">
          {profileLoadError ? (
            <div className="constella-profile__banner" role="alert">
              <div className="constella-profile__banner-main">
                <AlertCircle size={16} aria-hidden="true" />
                <span>{profileLoadError}</span>
              </div>
              <button
                type="button"
                className="constella-profile__btn constella-profile__btn--ghost"
                disabled={profileLoading}
                onClick={() => void refreshProfile()}
              >
                <RefreshCw size={14} aria-hidden="true" />
                <span>重试读取</span>
              </button>
            </div>
          ) : null}

          {/* ── 区块一：资料 ─────────────────────────────────────────────── */}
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
                  支持 PNG、JPG、WebP，原图不超过 10
                  MB，自动居中裁成正方形并缩放到 256×256。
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
                  <label
                    className="constella-profile__label"
                    htmlFor={nicknameId}
                  >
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

          {/* ── 区块二：总记忆 ───────────────────────────────────────────── */}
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
                data-over={globalOverLimit ? "true" : "false"}
              >
                {globalChars}/{PROFILE_LIMITS.globalMemory}
              </span>
            </div>

            <p className="constella-profile__desc">
              写你的大背景：在做什么、习惯、偏好。主管 Claude
              每次被叫醒都会读到。不要写密码、密钥。
            </p>

            <form
              className="constella-profile__form"
              onSubmit={(event) => void handleSaveGlobalMemory(event)}
            >
              <label className="constella-profile__sr-only" htmlFor={globalMemoryId}>
                总记忆内容
              </label>
              <textarea
                id={globalMemoryId}
                className="constella-profile__textarea constella-profile__textarea--lg"
                rows={8}
                value={globalDraft}
                placeholder="例如：正在做的项目、偏好的沟通风格、常用的工作约定…"
                onChange={(event) => {
                  setGlobalDraft(event.target.value);
                  setGlobalDirty(true);
                  setGlobalSaved(false);
                  setGlobalError(null);
                }}
                onKeyDown={(event) => {
                  if (
                    (event.metaKey || event.ctrlKey) &&
                    (event.key === "Enter" || event.key.toLowerCase() === "s")
                  ) {
                    event.preventDefault();
                    void handleSaveGlobalMemory();
                  }
                }}
              />

              {globalOverLimit ? (
                <p className="constella-profile__hint constella-profile__hint--danger">
                  已超出 {PROFILE_LIMITS.globalMemory} 字上限，请精简后再保存。
                </p>
              ) : null}

              <div className="constella-profile__actions">
                <button
                  type="submit"
                  className="constella-profile__btn constella-profile__btn--primary"
                  disabled={globalSaving || globalOverLimit}
                >
                  {globalSaving ? "保存中…" : "保存"}
                </button>
                {globalSaved ? (
                  <span className="constella-profile__ok" role="status">
                    <Check size={14} aria-hidden="true" />
                    <span>已保存</span>
                  </span>
                ) : null}
                {globalError ? (
                  <span className="constella-profile__error" role="alert">
                    <AlertCircle size={14} aria-hidden="true" />
                    <span>{globalError}</span>
                  </span>
                ) : null}
              </div>
            </form>
          </section>

          {/* ── 区块三：群聊记忆 ─────────────────────────────────────────── */}
          <section
            className="constella-profile__card"
            aria-labelledby="profile-section-group-memory"
          >
            <div className="constella-profile__card-head constella-profile__card-head--wrap">
              <div className="constella-profile__card-title-row">
                <Users size={16} aria-hidden="true" />
                <h2
                  id="profile-section-group-memory"
                  className="constella-profile__card-title"
                >
                  群聊记忆
                </h2>
              </div>

              {groups.length > 0 ? (
                <div className="constella-profile__group-picker">
                  <label
                    className="constella-profile__sr-only"
                    htmlFor={groupSelectId}
                  >
                    选择群聊
                  </label>
                  <div className="constella-profile__select-wrap">
                    <select
                      id={groupSelectId}
                      className="constella-profile__select"
                      value={selectedGroupId}
                      onChange={(event) =>
                        setSelectedGroupId(event.target.value)
                      }
                    >
                      {activeGroups.map((group) => (
                        <option key={group.id} value={group.id}>
                          {group.id === effectiveCurrentGroupId
                            ? `${group.name}（当前群）`
                            : group.name}
                        </option>
                      ))}
                      {archivedGroups.length > 0 ? (
                        <optgroup label="已归档">
                          {archivedGroups.map((group) => (
                            <option key={group.id} value={group.id}>
                              {group.name}（已归档）
                            </option>
                          ))}
                        </optgroup>
                      ) : null}
                    </select>
                  </div>
                </div>
              ) : null}
            </div>

            <p className="constella-profile__desc">
              群里被叫醒的 AI
              都会读到这里。临时拉进来的成员不用翻聊天记录，也能知道前情。
            </p>

            {groupsLoading && groups.length === 0 ? (
              <p className="constella-profile__empty" role="status">
                正在读取群列表…
              </p>
            ) : groupsError && groups.length === 0 ? (
              <div className="constella-profile__callout" role="alert">
                <div className="constella-profile__callout-body">
                  <AlertCircle size={15} aria-hidden="true" />
                  <span>{groupsError}</span>
                </div>
                <button
                  type="button"
                  className="constella-profile__btn constella-profile__btn--ghost"
                  onClick={() => void fetchFallbackGroups()}
                >
                  重试
                </button>
              </div>
            ) : groups.length === 0 ? (
              <p className="constella-profile__empty">
                还没有群聊，在群聊页新建群后即可管理群聊记忆。
              </p>
            ) : groupLoading ? (
              <p className="constella-profile__empty" role="status">
                正在读取本群记忆…
              </p>
            ) : groupLoadError ? (
              <div className="constella-profile__callout" role="alert">
                <div className="constella-profile__callout-body">
                  <AlertCircle size={15} aria-hidden="true" />
                  <span>{groupLoadError}</span>
                </div>
                <button
                  type="button"
                  className="constella-profile__btn constella-profile__btn--ghost"
                  onClick={() => void loadGroupMemory(selectedGroupId)}
                >
                  重试
                </button>
              </div>
            ) : (
              <div className="constella-profile__group-body">
                {/* 子块 1：你写的 */}
                <form
                  className="constella-profile__subblock"
                  onSubmit={(event) => void handleSaveGroupMemory(event)}
                >
                  <div className="constella-profile__label-row">
                    <label
                      className="constella-profile__sub-title"
                      htmlFor={groupMemoryId}
                    >
                      你写的
                    </label>
                    <span
                      className="constella-profile__counter"
                      data-over={groupTextOverLimit ? "true" : "false"}
                    >
                      {groupTextChars}/{PROFILE_LIMITS.groupMemory}
                    </span>
                  </div>

                  <textarea
                    id={groupMemoryId}
                    className="constella-profile__textarea"
                    rows={5}
                    value={groupTextDraft}
                    placeholder="写这个群的背景、分工约定、重要路径或注意事项…"
                    onChange={(event) => {
                      setGroupTextDraft(event.target.value);
                      setGroupTextDirty(true);
                      setGroupSaved(false);
                      setGroupSaveError(null);
                    }}
                    onKeyDown={(event) => {
                      if (
                        (event.metaKey || event.ctrlKey) &&
                        (event.key === "Enter" ||
                          event.key.toLowerCase() === "s")
                      ) {
                        event.preventDefault();
                        void handleSaveGroupMemory();
                      }
                    }}
                  />

                  {groupTextOverLimit ? (
                    <p className="constella-profile__hint constella-profile__hint--danger">
                      已超出 {PROFILE_LIMITS.groupMemory} 字上限，请精简后再保存。
                    </p>
                  ) : null}

                  <div className="constella-profile__actions">
                    <button
                      type="submit"
                      className="constella-profile__btn constella-profile__btn--primary"
                      disabled={groupSaving || groupTextOverLimit}
                    >
                      {groupSaving ? "保存中…" : "保存"}
                    </button>
                    {groupSaved ? (
                      <span className="constella-profile__ok" role="status">
                        <Check size={14} aria-hidden="true" />
                        <span>已保存</span>
                      </span>
                    ) : null}
                    {groupSaveError ? (
                      <span className="constella-profile__error" role="alert">
                        <AlertCircle size={14} aria-hidden="true" />
                        <span>{groupSaveError}</span>
                      </span>
                    ) : null}
                  </div>
                </form>

                {/* 子块 2：AI 记下的 */}
                <div className="constella-profile__subblock constella-profile__subblock--notes">
                  <div className="constella-profile__label-row">
                    <div className="constella-profile__sub-title-row">
                      <Sparkles size={14} aria-hidden="true" />
                      <h3 className="constella-profile__sub-title">AI 记下的</h3>
                    </div>
                    <span className="constella-profile__counter">
                      {displayNotes.length}/{PROFILE_LIMITS.notesKept} 条
                    </span>
                  </div>

                  {deleteError ? (
                    <p className="constella-profile__error" role="alert">
                      <AlertCircle size={14} aria-hidden="true" />
                      <span>{deleteError}</span>
                    </p>
                  ) : null}

                  {displayNotes.length === 0 ? (
                    <div className="constella-profile__empty-box">
                      AI 还没有为这个群记下笔记。群里有重要决定、偏好或文件位置时，AI
                      会自动记在这里。
                    </div>
                  ) : (
                    <ul className="constella-profile__notes">
                      {displayNotes.map((note) => {
                        const confirming = confirmDeleteId === note.id;
                        const deleting = deletingNoteId === note.id;
                        const authorName = displayNameForId(note.by);
                        return (
                          <li
                            key={note.id}
                            className="constella-profile__note"
                            data-confirming={confirming ? "true" : "false"}
                          >
                            <div className="constella-profile__note-head">
                              <div className="constella-profile__note-meta">
                                <span
                                  className="constella-profile__note-dot"
                                  style={{
                                    background: noteAuthorAccent(note.by),
                                  }}
                                  aria-hidden="true"
                                />
                                <span className="constella-profile__note-author">
                                  {authorName}
                                </span>
                                <time
                                  className="constella-profile__note-time"
                                  dateTime={note.at}
                                  title={note.at}
                                >
                                  {formatNoteTime(note.at)}
                                </time>
                              </div>

                              {!confirming ? (
                                <button
                                  type="button"
                                  className="constella-profile__icon-btn"
                                  aria-label={`删除 ${authorName} 记下的这条记忆`}
                                  title="删除"
                                  disabled={Boolean(deletingNoteId)}
                                  onClick={() => {
                                    setConfirmDeleteId(note.id);
                                    setDeleteError(null);
                                  }}
                                >
                                  <Trash2 size={14} aria-hidden="true" />
                                </button>
                              ) : null}
                            </div>

                            <p className="constella-profile__note-text">
                              {note.text}
                            </p>

                            {confirming ? (
                              <div
                                className="constella-profile__confirm-bar"
                                role="alertdialog"
                                aria-label="确认删除记忆"
                              >
                                <span className="constella-profile__confirm-msg">
                                  删掉后无法恢复，确定删除这条记录？
                                </span>
                                <div className="constella-profile__confirm-actions">
                                  <button
                                    type="button"
                                    className="constella-profile__btn constella-profile__btn--ghost"
                                    disabled={deleting}
                                    onClick={() => setConfirmDeleteId(null)}
                                  >
                                    取消
                                  </button>
                                  <button
                                    type="button"
                                    className="constella-profile__btn constella-profile__btn--danger"
                                    disabled={deleting}
                                    onClick={() =>
                                      void handleConfirmDeleteNote(note.id)
                                    }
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
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

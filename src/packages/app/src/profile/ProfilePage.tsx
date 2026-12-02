import { AlertCircle, Info, RefreshCw } from "lucide-react";
import type { Group } from "../chat/types";
import { GlobalMemoryCard } from "./GlobalMemoryCard";
import { ProfileBasicCard } from "./ProfileBasicCard";
import { useProfile } from "./ProfileContext";
import "./profile.css";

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

export function ProfilePage({ dark = false, className }: ProfilePageProps) {
  const {
    profile,
    loading: profileLoading,
    error: profileLoadError,
    refresh: refreshProfile,
    applyProfile,
  } = useProfile();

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

          <ProfileBasicCard profile={profile} onApplyProfile={applyProfile} />

          <GlobalMemoryCard
            globalMemory={profile.globalMemory}
            onApplyProfile={applyProfile}
          />

          <aside className="constella-profile__moved-note">
            <Info size={15} aria-hidden="true" />
            <span>
              各群的群记忆与 AI
              笔记已移至群聊右侧的「群信息」抽屉中，打开任意群聊点右上角「群信息」即可查看和编辑。
            </span>
          </aside>
        </div>
      </div>
    </div>
  );
}

import { isTauri } from "@tauri-apps/api/core";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { setUserNickname } from "../chat/members";
import { getProfile, type Profile } from "./api";
import { DEFAULT_NICKNAME, formatErrorMessage } from "./avatar";

export const DEFAULT_PROFILE: Profile = {
  nickname: DEFAULT_NICKNAME,
  gender: "unset",
  avatarDataUrl: null,
  globalMemory: "",
};

export interface ProfileContextValue {
  profile: Profile;
  loading: boolean;
  loaded: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  applyProfile: (next: Profile) => void;
}

const FALLBACK_CONTEXT: ProfileContextValue = {
  profile: DEFAULT_PROFILE,
  loading: false,
  loaded: false,
  error: null,
  refresh: async () => {},
  applyProfile: () => {},
};

const ProfileContext = createContext<ProfileContextValue>(FALLBACK_CONTEXT);

function normalizeProfile(raw: Profile): Profile {
  return {
    nickname: raw.nickname?.trim() || DEFAULT_NICKNAME,
    gender: raw.gender ?? "unset",
    avatarDataUrl: raw.avatarDataUrl ?? null,
    globalMemory: raw.globalMemory ?? "",
  };
}

export function ProfileProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile>(DEFAULT_PROFILE);
  const [loading, setLoading] = useState<boolean>(() => isTauri());
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeq = useRef(0);

  const applyProfile = useCallback((next: Profile) => {
    const normalized = normalizeProfile(next);
    setUserNickname(normalized.nickname);
    setProfile(normalized);
    setLoaded(true);
    setError(null);
  }, []);

  const refresh = useCallback(async () => {
    if (!isTauri()) {
      setLoading(false);
      setError("当前不在星汇桌面环境中，无法读取或保存个人资料。");
      return;
    }
    const seq = ++requestSeq.current;
    setLoading(true);
    try {
      const data = await getProfile();
      if (seq !== requestSeq.current) return;
      applyProfile(data);
    } catch (failure) {
      if (seq !== requestSeq.current) return;
      setError(formatErrorMessage(failure, "暂时无法读取个人资料。"));
    } finally {
      if (seq === requestSeq.current) {
        setLoading(false);
      }
    }
  }, [applyProfile]);

  useEffect(() => {
    if (!isTauri()) return;
    void refresh();
    return () => {
      requestSeq.current += 1;
    };
  }, [refresh]);

  const value = useMemo<ProfileContextValue>(
    () => ({
      profile,
      loading,
      loaded,
      error,
      refresh,
      applyProfile,
    }),
    [profile, loading, loaded, error, refresh, applyProfile],
  );

  return (
    <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>
  );
}

export function useProfile(): ProfileContextValue {
  return useContext(ProfileContext);
}

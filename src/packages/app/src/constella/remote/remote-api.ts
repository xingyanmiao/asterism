import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  formatRemoteError,
  isUnsupportedRemoteError,
} from "./remote-helpers.ts";

export type RemoteConnection = "off" | "connecting" | "connected" | "error";

export interface RemotePaired {
  openId: string;
  name: string | null;
}

export interface RemotePairing {
  code: string;
  expiresAt: string;
}

export interface RemoteStatus {
  enabled: boolean;
  hasCredentials: boolean;
  appId: string | null;
  connection: RemoteConnection;
  error: string | null;
  paired: RemotePaired | null;
  pairing: RemotePairing | null;
  targetGroupId: string | null;
  /** 飞书（国内）或 Lark（国际版）；旧后端没有这个字段时按飞书处理。 */
  platform?: RemotePlatform;
}

export type RemotePlatform = "feishu" | "lark";

export const REMOTE_STATUS_EVENT = "constella-remote:status";

export function getRemoteStatus(): Promise<RemoteStatus> {
  return invoke<RemoteStatus>("constella_remote_status");
}

export function setRemoteEnabled(enabled: boolean): Promise<RemoteStatus> {
  return invoke<RemoteStatus>("constella_remote_set_enabled", { enabled });
}

export function saveRemoteCredentials(
  appId: string,
  appSecret: string,
): Promise<RemoteStatus> {
  return invoke<RemoteStatus>("constella_remote_save_credentials", {
    appId,
    appSecret,
  });
}

export function clearRemoteCredentials(): Promise<RemoteStatus> {
  return invoke<RemoteStatus>("constella_remote_clear_credentials");
}

export function newRemotePairingCode(): Promise<RemotePairing> {
  return invoke<RemotePairing>("constella_remote_new_pairing_code");
}

export function unpairRemote(): Promise<RemoteStatus> {
  return invoke<RemoteStatus>("constella_remote_unpair");
}

export function setRemoteTargetGroup(
  groupId: string | null,
): Promise<RemoteStatus> {
  return invoke<RemoteStatus>("constella_remote_set_target_group", {
    groupId,
  });
}

export function setRemotePlatform(
  platform: RemotePlatform,
): Promise<RemoteStatus> {
  return invoke<RemoteStatus>("constella_remote_set_platform", { platform });
}

export interface UseRemoteStatusResult {
  status: RemoteStatus | null;
  loading: boolean;
  unsupported: boolean;
  error: string | null;
  applyStatus: (next: RemoteStatus) => void;
  applyPairing: (pairing: RemotePairing) => void;
  markUnsupported: () => void;
  refresh: () => Promise<void>;
}

/** 读取手机遥控状态并订阅后端推送的 constella-remote:status 事件。 */
export function useRemoteStatus(): UseRemoteStatusResult {
  const [status, setStatus] = useState<RemoteStatus | null>(null);
  const [loading, setLoading] = useState<boolean>(() => isTauri());
  const [unsupported, setUnsupported] = useState<boolean>(() => !isTauri());
  const [error, setError] = useState<string | null>(null);

  const revisionRef = useRef(0);
  const mountedRef = useRef(true);

  const applyStatus = useCallback((next: RemoteStatus) => {
    revisionRef.current += 1;
    setStatus(next);
    setUnsupported(false);
    setError(null);
    setLoading(false);
  }, []);

  const applyPairing = useCallback((pairing: RemotePairing) => {
    revisionRef.current += 1;
    setStatus((current) => (current ? { ...current, pairing } : current));
  }, []);

  const markUnsupported = useCallback(() => {
    revisionRef.current += 1;
    setUnsupported(true);
    setError(null);
    setLoading(false);
  }, []);

  const refresh = useCallback(async () => {
    if (!isTauri()) {
      setUnsupported(true);
      setLoading(false);
      return;
    }
    const before = revisionRef.current;
    setLoading(true);
    try {
      const next = await getRemoteStatus();
      if (!mountedRef.current || before !== revisionRef.current) return;
      setStatus(next);
      setUnsupported(false);
      setError(null);
    } catch (failure) {
      if (!mountedRef.current || before !== revisionRef.current) return;
      if (isUnsupportedRemoteError(failure)) {
        setUnsupported(true);
        setError(null);
      } else {
        setError(formatRemoteError(failure, "无法读取手机遥控状态。"));
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    if (!isTauri()) {
      setUnsupported(true);
      setLoading(false);
      return () => {
        mountedRef.current = false;
      };
    }

    const subscription = listen<RemoteStatus>(
      REMOTE_STATUS_EVENT,
      ({ payload }) => {
        if (!mountedRef.current) return;
        applyStatus(payload);
      },
    );

    void subscription
      .catch(() => {})
      .then(() => {
        if (mountedRef.current) void refresh();
      });

    return () => {
      mountedRef.current = false;
      void subscription.then(
        (unlisten) => unlisten(),
        () => {},
      );
    };
  }, [applyStatus, refresh]);

  return {
    status,
    loading,
    unsupported,
    error,
    applyStatus,
    applyPairing,
    markUnsupported,
    refresh,
  };
}

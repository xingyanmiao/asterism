import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Group } from "../../chat/types";
import { LoadingState } from "../../LoadingState";
import {
  Menu,
  Segments,
  SmallButton,
  ToggleRow,
} from "../../settings/SettingsControls";
import {
  Footnote,
  Notice,
  Page,
  Row,
  Section,
} from "../../settings/SettingsPrimitives";
import {
  clearRemoteCredentials,
  newRemotePairingCode,
  saveRemoteCredentials,
  setRemoteEnabled,
  setRemotePlatform,
  setRemoteTargetGroup,
  unpairRemote,
  useRemoteStatus,
  type RemoteStatus,
} from "./remote-api";
import {
  UNSUPPORTED_MESSAGE,
  connectionDisplay,
  formatRemoteError,
  isUnsupportedRemoteError,
} from "./remote-helpers";
import { RemoteCredentialsSection } from "./RemoteCredentialsSection";
import { RemotePairingSection } from "./RemotePairingSection";
import "./remote-settings.css";

const RECENT_ACTIVE_GROUP = "__constella_recent_active_group__";
const LAST_GROUP_KEY = "constella.chat.lastGroup";

interface ChatGroupsSnapshot {
  groups: Group[];
}

function readLastGroupId(): string | null {
  try {
    return localStorage.getItem(LAST_GROUP_KEY);
  } catch {
    return null;
  }
}

export function RemoteSettings({ groups = [] }: { groups?: readonly Group[] }) {
  const {
    status,
    loading,
    unsupported,
    error: loadError,
    applyStatus,
    applyPairing,
    markUnsupported,
    refresh,
  } = useRemoteStatus();

  const [fetchedGroups, setFetchedGroups] = useState<readonly Group[]>([]);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  // 若用户直接打开设置页尚未进入过群聊，则兜底读取一次群列表。
  useEffect(() => {
    if (groups.length > 0 || !isTauri()) return;
    let stopped = false;
    void invoke<ChatGroupsSnapshot>("constella_chat_snapshot", {
      selected: readLastGroupId(),
    })
      .then((snapshot) => {
        if (!stopped && Array.isArray(snapshot.groups)) {
          setFetchedGroups(snapshot.groups);
        }
      })
      .catch(() => {});
    return () => {
      stopped = true;
    };
  }, [groups.length]);

  const allGroups = groups.length > 0 ? groups : fetchedGroups;
  const targetGroupId = status?.targetGroupId ?? null;

  const groupOptions = useMemo<[string, string][]>(() => {
    const active = allGroups.filter((g) => g.id && !g.archived);
    const archived = allGroups.filter((g) => g.id && g.archived);
    const list: [string, string][] = [
      [RECENT_ACTIVE_GROUP, "最近活跃的群"],
      ...active.map((g): [string, string] => [g.id, g.name]),
      ...archived.map((g): [string, string] => [g.id, `${g.name}（已归档）`]),
    ];
    if (targetGroupId && !list.some(([value]) => value === targetGroupId)) {
      list.push([targetGroupId, targetGroupId]);
    }
    return list;
  }, [allGroups, targetGroupId]);

  async function runAction<T>(
    job: () => Promise<T>,
    onSuccess: (result: T) => void,
  ) {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setBusy(true);
    setActionError(null);
    try {
      const result = await job();
      onSuccess(result);
    } catch (failure) {
      if (isUnsupportedRemoteError(failure)) {
        markUnsupported();
      } else {
        setActionError(formatRemoteError(failure));
      }
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  }

  function runStatusAction(
    job: () => Promise<RemoteStatus>,
    after?: () => void,
  ) {
    void runAction(job, (next) => {
      applyStatus(next);
      after?.();
    });
  }

  const intro = (
    <p className="constella-remote__intro">
      用手机飞书给机器人发消息，消息会进星汇群聊，AI
      的回复会发回手机。消息会经过飞书服务器，别发密码和密钥。
    </p>
  );

  if (unsupported) {
    return (
      <Page>
        {intro}
        <Notice tone="warning">{UNSUPPORTED_MESSAGE}</Notice>
      </Page>
    );
  }

  if (!status) {
    return (
      <Page>
        {intro}
        {loading ? (
          <LoadingState label="正在读取手机遥控状态…" />
        ) : (
          <Notice
            tone="error"
            action={
              <SmallButton onClick={() => void refresh()}>重试</SmallButton>
            }
          >
            {loadError ?? "无法读取手机遥控状态。"}
          </Notice>
        )}
      </Page>
    );
  }

  const conn = connectionDisplay(status.connection);

  return (
    <Page>
      {intro}

      {actionError && <Notice tone="error">{actionError}</Notice>}

      <Section>
        <ToggleRow
          title="启用手机遥控"
          checked={status.enabled}
          disabled={busy}
          change={(enabled) => runStatusAction(() => setRemoteEnabled(enabled))}
        />
      </Section>

      <Section title="平台">
        <Row
          title="机器人建在哪里"
          subtitle="飞书是 open.feishu.cn，Lark 是 open.larksuite.com。切换后需要重新配对。"
        >
          <Segments
            label="机器人所在平台"
            value={status.platform ?? "feishu"}
            options={[
              ["feishu", "飞书"],
              ["lark", "Lark"],
            ]}
            disabled={busy}
            change={(platform) =>
              runStatusAction(() =>
                setRemotePlatform(platform === "lark" ? "lark" : "feishu"),
              )
            }
          />
        </Row>
      </Section>

      <RemoteCredentialsSection
        hasCredentials={status.hasCredentials}
        appId={status.appId}
        busy={busy}
        onSave={(appId, appSecret, onSaved) =>
          runStatusAction(
            () => saveRemoteCredentials(appId, appSecret),
            onSaved,
          )
        }
        onClear={(onCleared) =>
          runStatusAction(clearRemoteCredentials, onCleared)
        }
      />

      <Section title="连接状态">
        <Row title="连接状态">
          <span
            className="constella-remote__status"
            data-tone={conn.color}
            role="status"
          >
            <span className="constella-remote__dot" aria-hidden="true" />
            <span>{conn.label}</span>
          </span>
        </Row>
        {status.connection === "error" && status.error && (
          <Notice tone="error">{status.error}</Notice>
        )}
      </Section>

      <RemotePairingSection
        paired={status.paired}
        pairing={status.pairing}
        busy={busy}
        onGenerateCode={(onGenerated) =>
          void runAction(newRemotePairingCode, (pairing) => {
            onGenerated();
            applyPairing(pairing);
          })
        }
        onUnpair={(onUnpaired) => runStatusAction(unpairRemote, onUnpaired)}
      />

      <Section title="消息发到哪个群">
        <Row title="目标群聊">
          <Menu
            label="消息发到哪个群"
            value={targetGroupId ?? RECENT_ACTIVE_GROUP}
            options={groupOptions}
            width={200}
            disabled={busy}
            change={(value) =>
              runStatusAction(() =>
                setRemoteTargetGroup(
                  value === RECENT_ACTIVE_GROUP ? null : value,
                ),
              )
            }
          />
        </Row>
      </Section>

      <Footnote>
        <p className="constella-remote__note">
          Mac 和星汇需要保持开着；Mac 睡眠时收不到。AI
          需要批准的操作仍要回电脑上点。
        </p>
        <p className="constella-remote__note">飞书机器人怎么建：见操作指南</p>
      </Footnote>
    </Page>
  );
}

import { useState } from "react";
import { GroupManagement, type GroupMutation } from "../chat/GroupManagement";
import type { Group } from "../chat/types";
import {
  DispatchSettings,
  type DispatchSettingsState,
} from "./DispatchSettings";
import type { Snapshot } from "@agent-hud/protocol";
import { GroupAgentSettings } from "./extensions/GroupAgentSettings";
import { ExtensionsPage } from "./extensions/ExtensionsPage";
import type { useAgentSettings } from "./use-agent-settings";

type Settings = ReturnType<typeof useAgentSettings>;

function Loading({ settings }: { settings: Settings }) {
  return settings.loadError ? (
    <div className="constella-settings-message" role="alert">
      {settings.loadError}{" "}
      <button type="button" onClick={settings.retryLoad}>
        重试
      </button>
    </div>
  ) : (
    <p className="constella-settings-message" role="status">
      正在读取 Agent 与设置…
    </p>
  );
}

export function SaveError({ settings }: { settings: Settings }) {
  return (
    settings.saveError && (
      <div className="constella-settings-error" role="alert">
        {settings.saveError}{" "}
        <button type="button" onClick={settings.retrySave}>
          重试保存
        </button>
      </div>
    )
  );
}

export function Extensions({
  settings,
  dispatch,
  snapshot,
  active,
  onOpenUsage,
  dark,
}: {
  settings: Settings;
  dispatch: DispatchSettingsState;
  snapshot: Snapshot | null;
  active: boolean;
  onOpenUsage: () => void;
  dark: boolean;
}) {
  if (!settings.agents) return <Loading settings={settings} />;
  return (
    <ExtensionsPage
      agents={settings.agents}
      apiKeys={[]}
      dispatch={dispatch}
      snapshot={snapshot}
      active={active}
      onOpenUsage={onOpenUsage}
      groupOverrides={settings.groupOverrides}
      supervisor={settings.supervisor}
      callbacks={settings.callbacks}
      dark={dark}
    />
  );
}

export function GroupSettings({
  group,
  settings,
  mutate,
  onClose,
  dispatch,
}: {
  group: Group;
  mutate: GroupMutation;
  onClose: () => void;
  dispatch: DispatchSettingsState;
  settings: Settings;
}) {
  const [agentId, setAgentId] = useState("");
  const installed = settings.agents?.filter(
    (agent) => agent.status === "installed",
  );
  const agent =
    installed?.find((candidate) => candidate.id === agentId) ?? installed?.[0];
  return (
    <div className="constella-ext constella-group-settings">
      <header className="constella-ext__header">
        <h1 className="constella-ext__header-title">群信息</h1>
        <button
          type="button"
          className="constella-ext__btn constella-ext__btn--ghost"
          onClick={onClose}
        >
          返回群聊
        </button>
      </header>
      <div className="constella-group-settings-content">
        <GroupManagement group={group} agents={installed} mutate={mutate} />
        {group.managed && !group.archived && (
          <DispatchSettings group={group} dispatch={dispatch} />
        )}
        {!group.managed || group.archived ? null : !installed ? (
          <Loading settings={settings} />
        ) : agent ? (
          <>
            <label
              className="constella-ext__label"
              htmlFor="constella-group-agent"
            >
              配置 Agent
            </label>
            <select
              id="constella-group-agent"
              className="constella-ext__select"
              value={agent.id}
              onChange={(event) => setAgentId(event.target.value)}
            >
              {installed.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.name}
                </option>
              ))}
            </select>
            <GroupAgentSettings
              key={agent.id}
              agent={agent}
              group={group}
              groupOverrides={settings.groupOverrides}
              callbacks={settings.callbacks}
            />
          </>
        ) : (
          <p>未检测到本机 Agent。</p>
        )}
      </div>
    </div>
  );
}

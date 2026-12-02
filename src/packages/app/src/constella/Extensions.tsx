import { useState } from "react";
import { GroupManagement, type GroupMutation } from "../chat/GroupManagement";
import type { Group } from "../chat/types";
import {
  DispatchSettings,
  type DispatchSettingsState,
} from "./DispatchSettings";
import { AgentSettings } from "./extensions/AgentSettings";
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
  dark,
  settingsView,
  dispatch,
}: {
  settings: Settings;
  dark: boolean;
  settingsView: boolean;
  dispatch: DispatchSettingsState;
}) {
  if (!settings.agents) return <Loading settings={settings} />;
  return (
    <ExtensionsPage
      agents={settings.agents}
      apiKeys={[]}
      groups={[]}
      groupOverrides={settings.groupOverrides}
      supervisor={settings.supervisor}
      callbacks={settings.callbacks}
      dark={dark}
      settingsView={settingsView}
      globalSettings={settingsView && <DispatchSettings dispatch={dispatch} />}
    />
  );
}

export function GroupSettings({
  group,
  settings,
  mutate,
  dispatch,
}: {
  group: Group;
  mutate: GroupMutation;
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
        <h1 className="constella-ext__header-title">群设置</h1>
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
            <AgentSettings
              key={agent.id}
              agent={agent}
              groups={[group]}
              fixedGroup={group}
              groupOverrides={settings.groupOverrides}
              onUpdateGlobal={settings.callbacks.onUpdateAgentGlobal}
              onUpdateGroupOverride={settings.callbacks.onUpdateGroupOverride}
              onResetGroupOverride={settings.callbacks.onResetGroupOverride}
            />
          </>
        ) : (
          <p>未检测到本机 Agent。</p>
        )}
      </div>
    </div>
  );
}

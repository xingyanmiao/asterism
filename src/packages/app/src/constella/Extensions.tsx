import { useState } from "react";
import type { Group } from "../chat/types";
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
}: {
  settings: Settings;
  dark: boolean;
  settingsView: boolean;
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
    />
  );
}

export function GroupSettings({
  group,
  settings,
}: {
  group: Group;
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
        <dl>
          <dt>群名</dt>
          <dd>{group.name}</dd>
          <dt>成员</dt>
          <dd>
            {group.members.length
              ? group.members.map((member) => member.name).join("、")
              : "暂无成员"}
          </dd>
        </dl>
        <p>群管理和主管权限将在下一阶段开放。</p>
        {!installed ? (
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

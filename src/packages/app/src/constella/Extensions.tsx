import type { useConstellaHudData } from "../lib/use-constella-hud-data";
import { GroupInfoDrawer } from "../chat/GroupInfoDrawer";
import type { GroupMutation } from "../chat/GroupManagement";
import type { Group } from "../chat/types";
import type { DispatchSettingsState } from "./DispatchSettings";
import type { Snapshot } from "@agent-hud/protocol";
import type { UsageTarget } from "./UsageOverview";
import type { MemberAccountSettings } from "./extensions/MemberCard";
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
  memberAccounts,
  hud,
  dark,
}: {
  settings: Settings;
  dispatch: DispatchSettingsState;
  snapshot: Snapshot | null;
  active: boolean;
  onOpenUsage: (target: UsageTarget) => void;
  memberAccounts: MemberAccountSettings;
  hud: ReturnType<typeof useConstellaHudData>;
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
      memberAccounts={memberAccounts}
      hud={hud}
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
  return (
    <GroupInfoDrawer
      group={group}
      settings={settings}
      mutate={mutate}
      dispatch={dispatch}
      onClose={onClose}
    />
  );
}

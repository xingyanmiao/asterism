import { X } from "lucide-react";
import { useEffect } from "react";
import type { DispatchSettingsState } from "../constella/DispatchSettings";
import { GroupAgentSettings } from "../constella/extensions/GroupAgentSettings";
import { resolveActiveSupervisor } from "../constella/extensions/helpers";
import type { useAgentSettings } from "../constella/use-agent-settings";
import { GroupInfoDangerSection } from "./GroupInfoDangerSection";
import { GroupInfoMemorySection } from "./GroupInfoMemorySection";
import { GroupInfoMembersSection } from "./GroupInfoMembersSection";
import { GroupInfoRulesSection } from "./GroupInfoRulesSection";
import type { GroupMutation } from "./GroupManagement";
import { useGroupInfoDrawerContext } from "./group-info-context";
import type { Group } from "./types";
import "./group-info-drawer.css";
import "./group-info-sections.css";
import "./group-info-overrides.css";

type AgentSettingsState = ReturnType<typeof useAgentSettings>;

export interface GroupInfoDrawerProps {
  group: Group;
  settings: AgentSettingsState;
  mutate: GroupMutation;
  dispatch: DispatchSettingsState;
  onClose: () => void;
}

export function GroupInfoDrawer({
  group,
  settings,
  mutate,
  dispatch,
  onClose,
}: GroupInfoDrawerProps) {
  const { narrow, light, registerClose } = useGroupInfoDrawerContext();

  useEffect(() => {
    registerClose(onClose);
    return () => registerClose(null);
  }, [onClose, registerClose]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector('[data-slot="model-picker-layer"]')) return;
      event.preventDefault();
      onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const installed = settings.agents?.filter(
    (agent) => agent.status === "installed",
  );
  const activeSupervisor = settings.agents
    ? resolveActiveSupervisor(settings.supervisor, settings.agents)
    : null;

  const drawerClass = [
    "constella-info",
    "constella-ext",
    !light ? "constella-ext--dark" : "",
    narrow ? "constella-info--narrow" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <aside
      className={drawerClass}
      aria-label={`${group.name} 群信息`}
      data-slot="group-info-drawer"
    >
      <header className="constella-info__header">
        <div className="constella-info__header-title-wrap">
          <h1 className="constella-info__header-title">群信息</h1>
          {group.archived ? (
            <span className="constella-info__tag constella-info__tag--inherit">
              已归档
            </span>
          ) : null}
        </div>
        <button
          type="button"
          className="constella-info__close-btn"
          aria-label="关闭群信息"
          title="关闭 (Esc)"
          onClick={onClose}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </header>

      <div className="constella-info__scroll">
        <div className="constella-info__body">
          <GroupInfoMembersSection
            group={group}
            agents={installed}
            groupOverrides={settings.groupOverrides}
            supervisorId={activeSupervisor?.id}
            callbacks={settings.callbacks}
            mutate={mutate}
            light={light}
          />

          <GroupInfoRulesSection group={group} />

          <GroupInfoMemorySection group={group} />

          <GroupAgentSettings
            group={group}
            agents={installed}
            groupOverrides={settings.groupOverrides}
            callbacks={settings.callbacks}
            dispatch={dispatch}
            light={light}
            loadError={settings.loadError}
            onRetryLoad={settings.retryLoad}
          />

          <GroupInfoDangerSection group={group} mutate={mutate} />
        </div>
      </div>
    </aside>
  );
}

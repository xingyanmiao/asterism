import { SlidersHorizontal } from "lucide-react";
import { GroupOverrideRow } from "../../chat/GroupOverrideRow";
import {
  filterGroupMemberAgents,
  patchGroupLimitOverrides,
  type LimitOverride,
} from "../../chat/group-info-helpers";
import type { Group } from "../../chat/types";
import type { DispatchSettingsState } from "../DispatchSettings";
import { findGroupOverride } from "./helpers";
import type {
  AgentProfile,
  ExtensionsCallbacks,
  GroupOverride,
  LocalToolKind,
} from "./types";
import "./extensions.css";

export interface GroupAgentSettingsProps {
  group: Group;
  agents?: readonly AgentProfile[];
  groupOverrides: readonly GroupOverride[];
  callbacks: ExtensionsCallbacks;
  dispatch: DispatchSettingsState;
  light: boolean;
  loadError?: string;
  onRetryLoad?: () => void;
}

export function GroupAgentSettings({
  group,
  agents,
  groupOverrides,
  callbacks,
  dispatch,
  light,
  loadError,
  onRetryLoad,
}: GroupAgentSettingsProps) {
  const dispatchSettings = dispatch.view?.settings;
  const groupLimitMap = dispatchSettings?.groups[group.id];
  const memberAgents = agents
    ? filterGroupMemberAgents(group.members, agents)
    : undefined;

  function updateMemberLimit(
    toolId: LocalToolKind,
    nextLimit: LimitOverride | null,
  ) {
    if (!dispatchSettings || dispatch.busy) return;
    const next = structuredClone(dispatchSettings);
    next.groups = patchGroupLimitOverrides(
      dispatchSettings.groups,
      group.id,
      toolId,
      nextLimit,
    );
    void dispatch.update({ settings: next });
  }

  return (
    <section
      className="constella-info__card"
      aria-labelledby="constella-info-overrides-title"
    >
      <div className="constella-info__card-head">
        <div className="constella-info__card-title-row">
          <SlidersHorizontal size={15} aria-hidden="true" />
          <h2
            id="constella-info-overrides-title"
            className="constella-info__card-title"
          >
            本群覆盖
          </h2>
        </div>
        {memberAgents && memberAgents.length > 0 ? (
          <span className="constella-info__count">
            {memberAgents.length} 位 AI
          </span>
        ) : null}
      </div>

      <p className="constella-info__desc">
        仅列出本群成员的模型、思考强度与上限；未改动的自动继承全局默认。
      </p>

      {!group.managed ? (
        <p className="constella-info__muted">旧群暂不支持本群覆盖设置。</p>
      ) : group.archived ? (
        <p className="constella-info__muted">
          此群已归档，恢复后可调整本群覆盖。
        </p>
      ) : loadError ? (
        <div className="constella-info__callout" role="alert">
          <span>{loadError}</span>
          {onRetryLoad ? (
            <button
              type="button"
              className="constella-info__btn constella-info__btn--ghost"
              onClick={onRetryLoad}
            >
              重试
            </button>
          ) : null}
        </div>
      ) : !memberAgents ? (
        <p className="constella-info__muted" role="status">
          正在读取 Agent 与设置…
        </p>
      ) : memberAgents.length === 0 ? (
        <p className="constella-info__muted">
          本群还没有已安装的 AI 成员，可在上方添加。
        </p>
      ) : (
        <div className="constella-info__ov-list">
          {memberAgents.map((agent) => {
            const localTool =
              agent.source.kind === "local" ? agent.source.tool : null;
            const globalLimits = localTool
              ? dispatchSettings?.agents[localTool]
              : undefined;
            const limitOverride = localTool
              ? groupLimitMap?.[localTool]
              : undefined;
            return (
              <GroupOverrideRow
                key={`${group.id}:${agent.id}`}
                agent={agent}
                overrides={findGroupOverride(
                  groupOverrides,
                  group.id,
                  agent.id,
                )}
                globalLimits={globalLimits}
                limitOverride={limitOverride}
                dispatchBusy={dispatch.busy}
                dispatchReady={Boolean(dispatchSettings)}
                dispatchRevision={dispatch.revision}
                light={light}
                onUpdateOverride={(fields) =>
                  callbacks.onUpdateGroupOverride(group.id, agent.id, fields)
                }
                onUpdateLimit={(nextLimit) => {
                  if (localTool) updateMemberLimit(localTool, nextLimit);
                }}
                onLoadDispatch={() => void dispatch.update({})}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}

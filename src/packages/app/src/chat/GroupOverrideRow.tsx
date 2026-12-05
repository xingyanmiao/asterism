import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { MemberBot } from "../constella/MemberBot";
import {
  formatModelLabel,
  thinkingLabel,
} from "../constella/extensions/helpers";
import type {
  AgentOverrideFields,
  AgentProfile,
} from "../constella/extensions/types";
import { useAgentModels } from "../constella/extensions/use-agent-models";
import { GroupOverrideLimits } from "./GroupOverrideLimits";
import { GroupOverrideModel } from "./GroupOverrideModel";
import { GroupOverrideThinking } from "./GroupOverrideThinking";
import {
  clearOverrideFields,
  resolveMemberOverrideStatus,
  type LimitOverride,
  type LimitValues,
} from "./group-info-helpers";
import { inferBotKind } from "./members";

export interface GroupOverrideRowProps {
  agent: AgentProfile;
  overrides?: AgentOverrideFields;
  globalLimits?: LimitValues;
  limitOverride?: LimitOverride;
  dispatchBusy: boolean;
  dispatchReady: boolean;
  dispatchRevision: number;
  light: boolean;
  onUpdateOverride: (fields: AgentOverrideFields) => void;
  onUpdateLimit: (nextLimit: LimitOverride | null) => void;
  onLoadDispatch: () => void;
}

export function GroupOverrideRow({
  agent,
  overrides,
  globalLimits,
  limitOverride,
  dispatchBusy,
  dispatchReady,
  dispatchRevision,
  light,
  onUpdateOverride,
  onUpdateLimit,
  onLoadDispatch,
}: GroupOverrideRowProps) {
  const [expanded, setExpanded] = useState(false);
  const bodyId = useId();

  const modelQuery = useAgentModels(agent, expanded || agent.id === "codex");
  const status = resolveMemberOverrideStatus({
    agent: { ...agent, availableModels: modelQuery.modelOptions },
    overrides,
    globalLimits,
    limitOverride,
  });

  const modelSummary = status.effectiveModel
    ? formatModelLabel(agent, status.effectiveModel)
    : "自动检测";
  const thinkingSummary = agent.thinkingCapability.supported
    ? thinkingLabel(status.effectiveThinking)
    : "随模型选";
  const limitsSummary = status.effectiveLimits
    ? `${status.effectiveLimits.daily}/天 · ${status.effectiveLimits.hourly}/时`
    : "—";

  function handleResetRow() {
    if (
      !status.modelInherited ||
      !status.thinkingInherited ||
      !status.fastInherited
    ) {
      onUpdateOverride(
        clearOverrideFields(overrides, ["model", "thinkingEffort", "fast"]),
      );
    }
    if (!status.limitsInherited) {
      onUpdateLimit(null);
    }
  }

  return (
    <div
      className="constella-info__ov-row"
      data-expanded={expanded ? "true" : "false"}
      data-overridden={status.isInherited ? "false" : "true"}
    >
      <div className="constella-info__ov-head">
        <button
          type="button"
          className="constella-info__ov-toggle"
          aria-expanded={expanded}
          aria-controls={expanded ? bodyId : undefined}
          onClick={() => setExpanded((open) => !open)}
        >
          <span className="constella-info__ov-who">
            <MemberBot
              member={{
                memberId: agent.id,
                name: agent.name,
                kind: inferBotKind(agent.id, { name: agent.name }),
                status: "idle",
              }}
              still
              light={light}
              size={22}
            />
            <span className="constella-info__ov-name">{agent.name}</span>
          </span>
          <ChevronDown
            size={14}
            className="constella-info__ov-chevron"
            aria-hidden="true"
          />
        </button>

        <div className="constella-info__ov-status">
          {status.isInherited ? (
            <span className="constella-info__tag constella-info__tag--inherit">
              继承默认
            </span>
          ) : (
            <>
              <span className="constella-info__tag constella-info__tag--override">
                本群覆盖
              </span>
              <button
                type="button"
                className="constella-info__link-btn"
                disabled={dispatchBusy && !status.limitsInherited}
                onClick={handleResetRow}
              >
                恢复默认
              </button>
            </>
          )}
        </div>
      </div>

      <button
        type="button"
        className="constella-info__ov-metrics"
        onClick={() => setExpanded((open) => !open)}
      >
        <span
          className="constella-info__ov-chip"
          data-inherited={status.modelInherited ? "true" : "false"}
          title={`模型：${modelSummary}`}
        >
          模型 {modelSummary}
        </span>
        <span
          className="constella-info__ov-chip"
          data-inherited={status.thinkingInherited ? "true" : "false"}
        >
          思考 {thinkingSummary}
        </span>
        <span
          className="constella-info__ov-chip"
          data-inherited={status.limitsInherited ? "true" : "false"}
        >
          上限 {limitsSummary}
        </span>
      </button>

      {expanded ? (
        <div id={bodyId} className="constella-info__ov-body">
          <GroupOverrideModel
            agent={agent}
            modelQuery={modelQuery}
            effectiveModel={status.effectiveModel}
            modelInherited={status.modelInherited}
            onChange={(model) => onUpdateOverride({ ...overrides, model })}
            onReset={() =>
              onUpdateOverride(clearOverrideFields(overrides, ["model"]))
            }
          />

          <GroupOverrideThinking
            agent={{ ...agent, thinkingCapability: status.thinkingCapability }}
            supportsFast={status.supportsFast}
            fastInherited={status.fastInherited}
            effectiveFast={status.effectiveFast}
            onChangeFast={(fast) => onUpdateOverride({ ...overrides, fast })}
            onResetFast={() =>
              onUpdateOverride(clearOverrideFields(overrides, ["fast"]))
            }
            effectiveThinking={status.effectiveThinking}
            thinkingInherited={status.thinkingInherited}
            onChange={(thinkingEffort) =>
              onUpdateOverride({ ...overrides, thinkingEffort })
            }
            onReset={() =>
              onUpdateOverride(
                clearOverrideFields(overrides, ["thinkingEffort"]),
              )
            }
          />

          <GroupOverrideLimits
            globalLimits={globalLimits}
            limitOverride={limitOverride}
            limitsInherited={status.limitsInherited}
            dispatchBusy={dispatchBusy}
            dispatchReady={dispatchReady}
            dispatchRevision={dispatchRevision}
            onSaveLimit={onUpdateLimit}
            onLoadDispatch={onLoadDispatch}
          />
        </div>
      ) : null}
    </div>
  );
}

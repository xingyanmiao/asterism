import { Info } from "lucide-react";
import { THINKING_LEVELS } from "../constella/extensions/helpers";
import type {
  AgentProfile,
  ThinkingEffort,
} from "../constella/extensions/types";

export interface GroupOverrideThinkingProps {
  agent: AgentProfile;
  effectiveThinking: ThinkingEffort | null;
  thinkingInherited: boolean;
  onChange: (effort: ThinkingEffort) => void;
  onReset: () => void;
}

export function GroupOverrideThinking({
  agent,
  effectiveThinking,
  thinkingInherited,
  onChange,
  onReset,
}: GroupOverrideThinkingProps) {
  const { supported, supportedLevels, unsupportedReason } =
    agent.thinkingCapability;

  const isLevelAllowed = (level: ThinkingEffort): boolean => {
    if (!supported) return false;
    if (!supportedLevels) return true;
    return supportedLevels.includes(level);
  };

  return (
    <div className="constella-info__field">
      <div className="constella-info__label-row">
        <span className="constella-info__label">思考强度</span>
        <div className="constella-info__field-state">
          {!supported ? (
            <span className="constella-info__tag constella-info__tag--inherit">
              随模型选
            </span>
          ) : thinkingInherited ? (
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
                onClick={onReset}
              >
                恢复默认
              </button>
            </>
          )}
        </div>
      </div>

      <div
        className="constella-ext__effort-seg"
        role="radiogroup"
        aria-label={`${agent.name} 思考强度`}
        aria-disabled={!supported}
        data-disabled={!supported ? "true" : "false"}
        data-inherited={supported && thinkingInherited ? "true" : "false"}
      >
        {THINKING_LEVELS.map((level) => {
          const allowed = isLevelAllowed(level.value);
          const selected = supported && effectiveThinking === level.value;
          return (
            <button
              key={level.value}
              type="button"
              role="radio"
              aria-checked={selected}
              title={allowed ? level.hint : "当前工具或模型不支持此档位"}
              className="constella-ext__effort-btn"
              data-active={selected ? "true" : "false"}
              disabled={!allowed}
              onClick={() => onChange(level.value)}
            >
              {level.label}
            </button>
          );
        })}
      </div>

      {!supported ? (
        <p className="constella-info__hint constella-info__hint--inline">
          <Info size={12} aria-hidden="true" />
          <span>{unsupportedReason ?? "思考强度在上面选模型时一起选"}</span>
        </p>
      ) : null}
    </div>
  );
}

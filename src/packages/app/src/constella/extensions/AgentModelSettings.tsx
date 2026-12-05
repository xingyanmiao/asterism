import { Info } from "lucide-react";
import * as React from "react";
import { AgentFastSwitch } from "./AgentFastSwitch";
import type { useAgentModels } from "./use-agent-models";
import {
  THINKING_LEVELS,
  modelThinkingSettings,
  resolveThinkingEffort,
  thinkingLabel,
} from "./helpers";
import { ModelPicker } from "./ModelPicker";
import type {
  AgentOverrideFields,
  AgentProfile,
  ThinkingEffort,
} from "./types";

export function AgentModelSettings({
  agent,
  modelQuery,
  handleFastChange,
  effective,
  overrides,
  groupName,
  handleModelChange,
  handleResetModel,
  handleThinkingChange,
  handleResetThinking,
}: {
  agent: AgentProfile;
  modelQuery: ReturnType<typeof useAgentModels>;
  handleFastChange: (fast: boolean) => void;
  effective: AgentOverrideFields;
  overrides?: AgentOverrideFields;
  groupName?: string;
  handleModelChange: (model: string) => void;
  handleResetModel: () => void;
  handleThinkingChange: (effort: ThinkingEffort) => void;
  handleResetThinking: () => void;
}) {
  const isGroupScope = groupName !== undefined;
  const modelOverridden = overrides?.model !== undefined;
  const thinkingOverridden = overrides?.thinkingEffort !== undefined;
  const effectiveModel = effective.model ?? "";
  const [customModel, setCustomModel] = React.useState(false);
  const modelId = React.useId();
  const pickerId = React.useId();
  const { localTool, modelOptions, loadingModels, error, loadModels } =
    modelQuery;
  const { thinkingCapability, supportsFast } = modelThinkingSettings(
    agent,
    effectiveModel,
    modelOptions,
  );
  const effectiveThinking = resolveThinkingEffort(
    effective.thinkingEffort ?? null,
    thinkingCapability,
  );
  const levels = THINKING_LEVELS.filter(({ value }) =>
    thinkingCapability.supportedLevels.includes(value),
  );

  return (
    <>
      {/* 字段 1：模型选择 */}
      <div className="constella-ext__field">
        <div className="constella-ext__label-row">
          <label className="constella-ext__label" htmlFor={pickerId}>
            {isGroupScope ? "模型" : "默认模型"}
          </label>
          {isGroupScope ? (
            modelOverridden ? (
              <div className="constella-ext__field-state">
                <span className="constella-ext__override-tag">已覆盖</span>
                <button
                  type="button"
                  className="constella-ext__mini-reset"
                  onClick={handleResetModel}
                >
                  恢复默认
                </button>
              </div>
            ) : (
              <span className="constella-ext__inherit-tag">沿用默认</span>
            )
          ) : null}
          {localTool && (
            <button
              type="button"
              className="constella-ext__mini-reset"
              disabled={loadingModels}
              onClick={() => loadModels(true)}
            >
              刷新
            </button>
          )}
        </div>
        <ModelPicker
          id={pickerId}
          value={effectiveModel}
          options={modelOptions}
          loading={loadingModels}
          inherited={isGroupScope && !modelOverridden}
          autoLabel={isGroupScope && agent.model ? "沿用全局默认" : "自动检测"}
          isAutoActive={isGroupScope ? !modelOverridden : !effectiveModel}
          onChange={(nextModel) => {
            setCustomModel(false);
            if (isGroupScope && !nextModel) handleResetModel();
            else handleModelChange(nextModel);
          }}
          onOpenCustom={() => setCustomModel(true)}
        />
        {(loadingModels || error) && (
          <div className="constella-ext__field-hint" role="status">
            {loadingModels ? "正在读取可用模型…" : error}
          </div>
        )}
        {customModel && (
          <form
            className="constella-model-form"
            onSubmit={(event) => {
              event.preventDefault();
              const value = new FormData(event.currentTarget)
                .get("model")
                ?.toString()
                .trim();
              if (value) {
                handleModelChange(value);
                setCustomModel(false);
              }
            }}
          >
            <label htmlFor={modelId}>模型 ID</label>
            <input
              id={modelId}
              name="model"
              className="constella-ext__input constella-ext__input--mono"
              defaultValue={effectiveModel}
              placeholder="例如：claude-opus-5-5-high"
              required
            />
            <div className="constella-ext__model-custom-actions">
              <button
                type="submit"
                className="constella-ext__btn constella-ext__btn--primary"
              >
                保存模型
              </button>
              <button
                type="button"
                className="constella-ext__btn constella-ext__btn--ghost"
                onClick={() => setCustomModel(false)}
              >
                取消
              </button>
            </div>
          </form>
        )}
        {isGroupScope && !modelOverridden ? (
          <div className="constella-ext__field-hint">
            当前沿用全局默认模型；切换后将仅对「{groupName}」生效。
          </div>
        ) : null}
      </div>

      {/* 字段 2：思考强度分段控件 */}
      <div className="constella-ext__field">
        <div className="constella-ext__label-row">
          <span className="constella-ext__label">思考强度</span>
          {!thinkingCapability.supported ? (
            <span className="constella-ext__inherit-tag">随模型选</span>
          ) : isGroupScope ? (
            thinkingOverridden ? (
              <div className="constella-ext__field-state">
                <span className="constella-ext__override-tag">已覆盖</span>
                <button
                  type="button"
                  className="constella-ext__mini-reset"
                  onClick={handleResetThinking}
                >
                  恢复默认
                </button>
              </div>
            ) : (
              <span className="constella-ext__inherit-tag">沿用默认</span>
            )
          ) : null}
        </div>

        <div
          className="constella-ext__effort-seg"
          role="radiogroup"
          aria-label="思考强度"
          aria-disabled={!thinkingCapability.supported}
          data-disabled={!thinkingCapability.supported ? "true" : "false"}
          data-inherited={
            isGroupScope && thinkingCapability.supported && !thinkingOverridden
              ? "true"
              : "false"
          }
        >
          {levels.map((level) => {
            const allowed = thinkingCapability.supported;
            const selected =
              thinkingCapability.supported && effectiveThinking === level.value;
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
                onClick={() => handleThinkingChange(level.value)}
              >
                {thinkingLabel(level.value)}
              </button>
            );
          })}
        </div>

        {supportsFast && (
          <AgentFastSwitch
            checked={effective.fast ?? false}
            onChange={handleFastChange}
          />
        )}

        {!thinkingCapability.supported ? (
          <div className="constella-ext__field-hint constella-ext__field-hint--muted">
            <Info size={12} aria-hidden="true" />
            <span>
              {thinkingCapability.unsupportedReason ??
                "思考强度在上面选模型时一起选"}
            </span>
          </div>
        ) : thinkingCapability.unsupportedReason ? (
          <div className="constella-ext__field-hint">
            {thinkingCapability.unsupportedReason}
          </div>
        ) : isGroupScope && !thinkingOverridden ? (
          <div className="constella-ext__field-hint">
            当前沿用全局默认；点选其他档位即可仅为本群覆盖。
          </div>
        ) : null}
      </div>
    </>
  );
}

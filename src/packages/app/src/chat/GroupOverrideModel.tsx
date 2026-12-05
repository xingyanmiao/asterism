import { useId, useState } from "react";
import { ModelPicker } from "../constella/extensions/ModelPicker";
import type { AgentProfile } from "../constella/extensions/types";
import type { useAgentModels } from "../constella/extensions/use-agent-models";

export interface GroupOverrideModelProps {
  agent: AgentProfile;
  modelQuery: ReturnType<typeof useAgentModels>;
  effectiveModel: string;
  modelInherited: boolean;
  onChange: (model: string) => void;
  onReset: () => void;
}

export function GroupOverrideModel({
  agent,
  modelQuery,
  effectiveModel,
  modelInherited,
  onChange,
  onReset,
}: GroupOverrideModelProps) {
  const pickerId = useId();
  const customId = useId();
  const [customModel, setCustomModel] = useState(false);

  const { localTool, modelOptions, loadingModels, error, loadModels } =
    modelQuery;

  return (
    <div className="constella-info__field">
      <div className="constella-info__label-row">
        <label className="constella-info__label" htmlFor={pickerId}>
          模型
        </label>
        <div className="constella-info__field-state">
          {modelInherited ? (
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
          {localTool ? (
            <button
              type="button"
              className="constella-info__link-btn"
              disabled={loadingModels}
              onClick={() => loadModels(true)}
            >
              刷新
            </button>
          ) : null}
        </div>
      </div>

      <ModelPicker
        id={pickerId}
        value={effectiveModel}
        options={modelOptions}
        loading={loadingModels}
        inherited={modelInherited}
        autoLabel={agent.model ? "继承全局默认" : "自动检测"}
        isAutoActive={modelInherited}
        onChange={(nextModel) => {
          setCustomModel(false);
          if (!nextModel) onReset();
          else onChange(nextModel);
        }}
        onOpenCustom={() => setCustomModel(true)}
      />

      {loadingModels || error ? (
        <p className="constella-info__hint" role="status">
          {loadingModels ? "正在读取可用模型…" : error}
        </p>
      ) : null}

      {customModel ? (
        <form
          className="constella-model-form"
          onSubmit={(event) => {
            event.preventDefault();
            const value = new FormData(event.currentTarget)
              .get("model")
              ?.toString()
              .trim();
            if (value) {
              onChange(value);
              setCustomModel(false);
            }
          }}
        >
          <label htmlFor={customId}>模型 ID</label>
          <input
            id={customId}
            name="model"
            className="constella-info__input"
            defaultValue={effectiveModel}
            placeholder="例如：claude-opus-4-6"
            required
          />
          <div className="constella-info__actions">
            <button
              type="submit"
              className="constella-info__btn constella-info__btn--primary"
            >
              保存模型
            </button>
            <button
              type="button"
              className="constella-info__btn constella-info__btn--ghost"
              onClick={() => setCustomModel(false)}
            >
              取消
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

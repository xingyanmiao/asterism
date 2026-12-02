import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ModelPicker } from "../constella/extensions/ModelPicker";
import type { AgentProfile, ModelOption } from "../constella/extensions/types";

export interface GroupOverrideModelProps {
  agent: AgentProfile;
  effectiveModel: string;
  modelInherited: boolean;
  onChange: (model: string) => void;
  onReset: () => void;
}

export function GroupOverrideModel({
  agent,
  effectiveModel,
  modelInherited,
  onChange,
  onReset,
}: GroupOverrideModelProps) {
  const pickerId = useId();
  const customId = useId();
  const [customModel, setCustomModel] = useState(false);

  const localTool = agent.source.kind === "local" ? agent.source.tool : null;
  const [modelQuery, setModelQuery] = useState<{
    tool: NonNullable<typeof localTool>;
    models?: ModelOption[];
    error?: string;
  }>();
  const requestId = useRef(0);

  const loadModels = useCallback(
    (refresh: boolean) => {
      if (!localTool) return;
      const id = ++requestId.current;
      setModelQuery({ tool: localTool });
      void invoke<ModelOption[]>("constella_agent_models", {
        agent: localTool,
        refresh,
      }).then(
        (models) => {
          if (id === requestId.current) {
            setModelQuery({ tool: localTool, models });
          }
        },
        (failure: unknown) => {
          if (id === requestId.current) {
            setModelQuery({
              tool: localTool,
              error:
                typeof failure === "string"
                  ? failure
                  : "暂时无法读取可用模型。",
            });
          }
        },
      );
    },
    [localTool],
  );

  useEffect(() => {
    loadModels(false);
    return () => {
      requestId.current += 1;
    };
  }, [loadModels]);

  const currentQuery = modelQuery?.tool === localTool ? modelQuery : undefined;
  const loadingModels =
    localTool !== null && !currentQuery?.models && !currentQuery?.error;
  const modelOptions = localTool
    ? (currentQuery?.models ?? [])
    : agent.availableModels;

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

      {loadingModels || currentQuery?.error ? (
        <p className="constella-info__hint" role="status">
          {loadingModels ? "正在读取可用模型…" : currentQuery?.error}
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

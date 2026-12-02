import { Brain, Check, Zap } from "lucide-react";
import type { ModelEntry, ModelVariant } from "./model-grouping";
import { findBestVariant, formatEffortLabel } from "./model-query";

export interface ModelVariantBarProps {
  model: ModelEntry;
  variant: ModelVariant;
  onSelectVariant: (next: ModelVariant) => void;
  onDone: () => void;
}

export function ModelVariantBar({
  model,
  variant,
  onSelectVariant,
  onDone,
}: ModelVariantBarProps) {
  const showEfforts = model.efforts.length > 1;
  const showSwitches = model.hasFast || model.hasThinkingToggle;

  if (!showEfforts && !showSwitches) return null;

  return (
    <div
      className="constella-ext__model-variant-bar"
      data-slot="model-variant-bar"
    >
      <div className="constella-ext__model-variant-head">
        <div className="constella-ext__model-variant-meta">
          <span className="constella-ext__model-variant-title">
            {model.name}
          </span>
          <code className="constella-ext__model-variant-id" title={variant.id}>
            {variant.id}
          </code>
        </div>
        <button
          type="button"
          className="constella-ext__model-done-btn"
          onClick={onDone}
        >
          <Check size={13} aria-hidden="true" />
          完成
        </button>
      </div>

      <div className="constella-ext__model-variant-controls">
        {showEfforts ? (
          <div
            className="constella-ext__model-effort-seg"
            role="radiogroup"
            aria-label="思考强度档位"
          >
            {model.efforts.map((effort) => {
              const active = variant.effort === effort;
              const key = effort ?? "__default__";
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className="constella-ext__model-effort-btn"
                  data-active={active ? "true" : "false"}
                  onClick={() =>
                    onSelectVariant(
                      findBestVariant(
                        model,
                        {
                          effort,
                          fast: variant.fast,
                          thinking: variant.thinking,
                        },
                        "effort",
                      ),
                    )
                  }
                >
                  {formatEffortLabel(effort)}
                </button>
              );
            })}
          </div>
        ) : null}

        {showSwitches ? (
          <div className="constella-ext__model-switches">
            {model.hasFast ? (
              <button
                type="button"
                role="switch"
                aria-checked={variant.fast}
                className="constella-ext__model-toggle"
                data-active={variant.fast ? "true" : "false"}
                onClick={() =>
                  onSelectVariant(
                    findBestVariant(
                      model,
                      {
                        effort: variant.effort,
                        fast: !variant.fast,
                        thinking: variant.thinking,
                      },
                      "fast",
                    ),
                  )
                }
              >
                <Zap size={13} aria-hidden="true" />
                <span>快速</span>
                <span
                  className="constella-ext__model-toggle-track"
                  aria-hidden="true"
                >
                  <span className="constella-ext__model-toggle-thumb" />
                </span>
              </button>
            ) : null}

            {model.hasThinkingToggle ? (
              <button
                type="button"
                role="switch"
                aria-checked={variant.thinking}
                className="constella-ext__model-toggle"
                data-active={variant.thinking ? "true" : "false"}
                onClick={() =>
                  onSelectVariant(
                    findBestVariant(
                      model,
                      {
                        effort: variant.effort,
                        fast: variant.fast,
                        thinking: !variant.thinking,
                      },
                      "thinking",
                    ),
                  )
                }
              >
                <Brain size={13} aria-hidden="true" />
                <span>深度思考</span>
                <span
                  className="constella-ext__model-toggle-track"
                  aria-hidden="true"
                >
                  <span className="constella-ext__model-toggle-thumb" />
                </span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

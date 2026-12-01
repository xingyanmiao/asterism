import { AlertTriangle, Eye, EyeOff, Key, Lock, X } from "lucide-react";
import * as React from "react";
import { API_PROVIDER_PRESETS } from "./helpers";
import type {
  AddApiKeyPayload,
  ApiProviderId,
  ApiProviderPreset,
} from "./types";

export interface AddApiKeyDialogProps {
  open: boolean;
  onClose: () => void;
  /**
   * 一次性回调：将明文密钥交给宿主写入 macOS 钥匙串。
   * 组件在调用后立即清空输入框与状态中的明文值。
   */
  onSubmit: (payload: AddApiKeyPayload) => void | Promise<void>;
  /** 可覆盖默认服务商预设列表 */
  presets?: readonly ApiProviderPreset[];
  /** 独立使用时可强制深色 token */
  dark?: boolean;
  saveDisabled?: boolean;
}

export function AddApiKeyDialog({
  open,
  onClose,
  onSubmit,
  presets = API_PROVIDER_PRESETS,
  dark = false,
  saveDisabled = false,
}: AddApiKeyDialogProps) {
  const firstPreset = presets[0];
  const initialProvider: ApiProviderId = firstPreset?.id ?? "deepseek";
  const initialModel = firstPreset?.defaultModel ?? "";

  const [provider, setProvider] =
    React.useState<ApiProviderId>(initialProvider);
  const [label, setLabel] = React.useState("");
  const [model, setModel] = React.useState(initialModel);
  const [baseUrl, setBaseUrl] = React.useState("");
  const [apiKey, setApiKey] = React.useState("");
  const [showKey, setShowKey] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const keyInputRef = React.useRef<HTMLInputElement>(null);
  const nameInputRef = React.useRef<HTMLInputElement>(null);
  const titleId = React.useId();

  const activePreset = React.useMemo(
    () => presets.find((p) => p.id === provider) ?? presets[0],
    [presets, provider],
  );

  const wipeSecret = React.useCallback(() => {
    setApiKey("");
    setShowKey(false);
    if (keyInputRef.current) {
      keyInputRef.current.value = "";
    }
  }, []);

  const resetForm = React.useCallback(() => {
    const def = presets[0];
    setProvider(def?.id ?? "deepseek");
    setLabel("");
    setModel(def?.defaultModel ?? "");
    setBaseUrl("");
    setErrorMsg(null);
    setSubmitting(false);
    wipeSecret();
  }, [presets, wipeSecret]);

  // 关闭或卸载时立即清理表单中的明文密钥
  React.useEffect(() => {
    if (!open) {
      resetForm();
      return;
    }
    const timer = window.setTimeout(() => {
      nameInputRef.current?.focus();
    }, 30);
    return () => {
      window.clearTimeout(timer);
    };
  }, [open, resetForm]);

  React.useEffect(() => {
    return () => {
      if (keyInputRef.current) {
        keyInputRef.current.value = "";
      }
    };
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        e.preventDefault();
        wipeSecret();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, submitting, wipeSecret, onClose]);

  if (!open) return null;

  const handleProviderChange = (nextId: ApiProviderId) => {
    setProvider(nextId);
    const preset = presets.find((p) => p.id === nextId);
    if (preset) {
      setModel(preset.defaultModel);
      if (!preset.supportsCustomBaseUrl) {
        setBaseUrl("");
      }
    }
    setErrorMsg(null);
  };

  const trimmedLabel = label.trim();
  const trimmedModel = model.trim();
  const trimmedKey = apiKey.trim();
  const trimmedBaseUrl = baseUrl.trim();
  const needsBaseUrl = Boolean(activePreset?.supportsCustomBaseUrl);

  const canSubmit =
    !saveDisabled &&
    !submitting &&
    trimmedLabel.length > 0 &&
    trimmedModel.length > 0 &&
    trimmedKey.length > 0 &&
    (!needsBaseUrl || trimmedBaseUrl.length > 0);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canSubmit) return;

    const payload: AddApiKeyPayload = {
      provider,
      providerName: activePreset?.name ?? provider,
      label: trimmedLabel,
      apiKey: trimmedKey,
      model: trimmedModel,
      ...(trimmedBaseUrl.length > 0 ? { baseUrl: trimmedBaseUrl } : {}),
    };

    // 提交触发时立即清空明文状态与 DOM 输入值，不在组件内存滞留
    wipeSecret();
    setErrorMsg(null);
    setSubmitting(true);

    try {
      await onSubmit(payload);
      resetForm();
      onClose();
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : "存入钥匙串失败，请检查权限后重新填写密钥";
      setErrorMsg(msg);
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    if (submitting) return;
    wipeSecret();
    onClose();
  };

  const wrapperClass = [
    "constella-ext__dialog-layer",
    dark ? "constella-ext--dark" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const presetModels = activePreset?.models ?? [];

  return (
    <div className={wrapperClass} data-slot="add-api-key-dialog">
      <div
        className="constella-ext__dialog-backdrop"
        onClick={handleClose}
        aria-hidden="true"
      />
      <div
        className="constella-ext__dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="constella-ext__dialog-header">
          <div className="constella-ext__dialog-title-row">
            <span className="constella-ext__dialog-icon" aria-hidden="true">
              <Key size={16} />
            </span>
            <div>
              <h2 id={titleId} className="constella-ext__dialog-title">
                接入新 Agent（API Key）
              </h2>
              <p className="constella-ext__dialog-sub">
                直连外部模型接口，作为独立成员加入星汇协作
              </p>
            </div>
          </div>
          <button
            type="button"
            className="constella-ext__icon-btn"
            aria-label="关闭弹窗"
            disabled={submitting}
            onClick={handleClose}
          >
            <X size={16} />
          </button>
        </div>

        <form className="constella-ext__dialog-body" onSubmit={handleSubmit}>
          <div
            className="constella-ext__callout constella-ext__callout--warn"
            role="note"
          >
            <span className="constella-ext__callout-icon" aria-hidden="true">
              <AlertTriangle size={16} />
            </span>
            <div className="constella-ext__callout-content">
              <div className="constella-ext__callout-title">
                按量计费由你承担，密钥只存在本机钥匙串
              </div>
              <div className="constella-ext__callout-desc">
                API
                调用费用由对应服务商直接向你结算。星汇不落明文文件、不记日志、不上传云端，保存后界面仅显示末四位。
              </div>
            </div>
          </div>

          <div className="constella-ext__field">
            <span className="constella-ext__label">选择服务商</span>
            <div
              className="constella-ext__provider-grid"
              role="radiogroup"
              aria-label="服务商"
            >
              {presets.map((item) => {
                const selected = item.id === provider;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className="constella-ext__provider-pill"
                    data-active={selected ? "true" : "false"}
                    disabled={submitting}
                    onClick={() => handleProviderChange(item.id)}
                  >
                    {item.name}
                  </button>
                );
              })}
            </div>
            {activePreset?.note ? (
              <div className="constella-ext__field-hint">
                {activePreset.note}
              </div>
            ) : null}
          </div>

          <div className="constella-ext__dialog-row">
            <div className="constella-ext__field">
              <label
                className="constella-ext__label"
                htmlFor="constella-key-label"
              >
                显示名称
              </label>
              <input
                ref={nameInputRef}
                id="constella-key-label"
                type="text"
                className="constella-ext__input"
                value={label}
                disabled={submitting}
                placeholder={`例如：${activePreset?.name ?? "自定义"} 主力`}
                maxLength={48}
                onChange={(e) => setLabel(e.target.value)}
                required
              />
            </div>

            <div className="constella-ext__field">
              <label
                className="constella-ext__label"
                htmlFor="constella-key-model"
              >
                默认模型
              </label>
              {presetModels.length > 0 ? (
                <div className="constella-ext__select-wrap">
                  <select
                    id="constella-key-model"
                    className="constella-ext__select"
                    value={model}
                    disabled={submitting}
                    onChange={(e) => setModel(e.target.value)}
                  >
                    {presetModels.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.tag ? `${opt.label}（${opt.tag}）` : opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <input
                  id="constella-key-model"
                  type="text"
                  className="constella-ext__input constella-ext__input--mono"
                  value={model}
                  disabled={submitting}
                  placeholder="例如：deepseek-reasoner"
                  onChange={(e) => setModel(e.target.value)}
                  required
                />
              )}
            </div>
          </div>

          {needsBaseUrl ? (
            <div className="constella-ext__field">
              <label
                className="constella-ext__label"
                htmlFor="constella-key-baseurl"
              >
                兼容接口 Base URL
              </label>
              <input
                id="constella-key-baseurl"
                type="url"
                className="constella-ext__input constella-ext__input--mono"
                value={baseUrl}
                disabled={submitting}
                placeholder="https://api.example.com/v1"
                onChange={(e) => setBaseUrl(e.target.value)}
                required
              />
            </div>
          ) : null}

          <div className="constella-ext__field">
            <div className="constella-ext__label-row">
              <label
                className="constella-ext__label"
                htmlFor="constella-key-secret"
              >
                API Key
              </label>
              <span className="constella-ext__keychain-tag">
                <Lock size={11} aria-hidden="true" />
                提交后立即清空输入框
              </span>
            </div>
            <div className="constella-ext__secret-wrap">
              <input
                ref={keyInputRef}
                id="constella-key-secret"
                type={showKey ? "text" : "password"}
                className="constella-ext__input constella-ext__input--mono constella-ext__secret-input"
                value={apiKey}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                placeholder={
                  activePreset?.keyPlaceholder ?? "粘贴服务商提供的 API Key"
                }
                disabled={saveDisabled || submitting}
                onChange={(e) => setApiKey(e.target.value)}
                required
              />
              <button
                type="button"
                className="constella-ext__secret-toggle"
                aria-label={showKey ? "隐藏密钥" : "临时显示密钥"}
                title={showKey ? "隐藏" : "显示"}
                disabled={submitting || saveDisabled}
                onClick={() => setShowKey((v) => !v)}
              >
                {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>

          {errorMsg ? (
            <div
              className="constella-ext__callout constella-ext__callout--danger"
              role="alert"
            >
              <span className="constella-ext__callout-desc">{errorMsg}</span>
            </div>
          ) : null}

          {saveDisabled && <p role="status">下一阶段开放</p>}
          <div className="constella-ext__dialog-footer">
            <button
              type="button"
              className="constella-ext__btn constella-ext__btn--ghost"
              disabled={submitting}
              onClick={handleClose}
            >
              取消
            </button>
            <button
              type="submit"
              className="constella-ext__btn constella-ext__btn--primary"
              disabled={!canSubmit}
            >
              <Lock size={13} aria-hidden="true" />
              {saveDisabled
                ? "保存"
                : submitting
                  ? "正在写入钥匙串…"
                  : "存入钥匙串并接入"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

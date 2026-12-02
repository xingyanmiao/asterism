import { Lock, Shield, Trash2 } from "lucide-react";
import { useState } from "react";
import { formatShortDate } from "./helpers";
import type { AgentProfile, ApiKeyEntry, ExtensionsCallbacks } from "./types";

export function AgentDetails({
  agent,
  apiKeyEntry,
  onDeleteApiKey,
}: {
  agent: AgentProfile;
  apiKeyEntry?: ApiKeyEntry;
  onDeleteApiKey?: ExtensionsCallbacks["onDeleteApiKey"];
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletingKey, setDeletingKey] = useState(false);
  const handleDeleteKeyConfirm = async () => {
    if (agent.source.kind !== "api-key" || !onDeleteApiKey || deletingKey) {
      return;
    }
    setDeletingKey(true);
    try {
      await onDeleteApiKey(agent.source.keyId);
      setConfirmDelete(false);
    } finally {
      setDeletingKey(false);
    }
  };

  return (
    <>
      {agent.source.kind === "local" ? (
        <section className="constella-ext__info-card">
          <div className="constella-ext__info-title">
            <Shield size={13} aria-hidden="true" />
            本机工具合规说明
          </div>
          <div className="constella-ext__info-text">
            真实叫醒通过原版工具运行，沿用工具的本机登录。默认不读取登录凭证；你在成员卡上开启该服务的额度读取后，星汇只在本机用它查询额度，不保存、不外传。
          </div>
          {agent.source.binaryPath ? (
            <div className="constella-ext__path-line">
              <span>路径</span>
              <code>{agent.source.binaryPath}</code>
            </div>
          ) : null}
        </section>
      ) : (
        <section className="constella-ext__info-card">
          <div className="constella-ext__info-title">
            <Lock size={13} aria-hidden="true" />
            macOS 钥匙串凭据
          </div>
          <div className="constella-ext__kv-list">
            <div className="constella-ext__kv-row">
              <span>服务商</span>
              <strong>{agent.source.providerName}</strong>
            </div>
            {apiKeyEntry ? (
              <>
                <div className="constella-ext__kv-row">
                  <span>密钥标识</span>
                  <code>•••• {apiKeyEntry.lastFour}</code>
                </div>
                <div className="constella-ext__kv-row">
                  <span>添加时间</span>
                  <span>{formatShortDate(apiKeyEntry.createdAt)}</span>
                </div>
              </>
            ) : null}
            {agent.source.baseUrl ? (
              <div className="constella-ext__kv-row">
                <span>接口地址</span>
                <code className="constella-ext__kv-url">
                  {agent.source.baseUrl}
                </code>
              </div>
            ) : null}
          </div>
          <div className="constella-ext__info-text">
            明文密钥仅存本机 macOS 钥匙串，组件无法读取；按量计费费用由你承担。
          </div>

          {onDeleteApiKey ? (
            <div className="constella-ext__danger-zone">
              {confirmDelete ? (
                <div className="constella-ext__confirm-row">
                  <span className="constella-ext__confirm-text">
                    确定从钥匙串永久移除？
                  </span>
                  <div className="constella-ext__confirm-actions">
                    <button
                      type="button"
                      className="constella-ext__btn constella-ext__btn--ghost constella-ext__btn--sm"
                      disabled={deletingKey}
                      onClick={() => setConfirmDelete(false)}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      className="constella-ext__btn constella-ext__btn--danger constella-ext__btn--sm"
                      disabled={deletingKey}
                      onClick={handleDeleteKeyConfirm}
                    >
                      {deletingKey ? "删除中…" : "确认删除"}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="constella-ext__btn constella-ext__btn--danger-outline constella-ext__btn--sm"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 size={13} aria-hidden="true" />
                  从钥匙串删除此密钥
                </button>
              )}
            </div>
          ) : null}
        </section>
      )}
    </>
  );
}

import { AlertTriangle, Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { GroupMutation } from "./GroupManagement";
import type { Group } from "./types";

export function GroupInfoDangerSection({
  group,
  mutate,
}: {
  group: Group;
  mutate: GroupMutation;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const inFlight = useRef(false);

  useEffect(() => {
    setConfirming(false);
    setError(undefined);
  }, [group.id, group.archived]);

  async function toggleArchive(archived: boolean) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await mutate({ action: "archive", id: group.id, archived });
      setConfirming(false);
    } catch (failure) {
      setError(
        typeof failure === "string" ? failure : "操作未完成，请稍后重试。",
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section
      className="constella-info__card constella-info__card--danger"
      aria-labelledby="constella-info-danger-title"
    >
      <div className="constella-info__card-head">
        <div className="constella-info__card-title-row constella-info__card-title-row--danger">
          <AlertTriangle size={15} aria-hidden="true" />
          <h2
            id="constella-info-danger-title"
            className="constella-info__card-title"
          >
            危险区
          </h2>
        </div>
      </div>

      {!group.managed ? (
        <p className="constella-info__muted">
          旧群仅供查看，不支持归档或删除。
        </p>
      ) : (
        <div className="constella-info__danger-body">
          <p className="constella-info__desc">
            {group.archived
              ? "此群已归档，恢复后可重新发送消息和参与派发。"
              : "归档后本群会移入左侧「已归档」列表并停止派发，记录和配置保留，可随时恢复。"}
          </p>

          {!confirming ? (
            <div className="constella-info__actions">
              <button
                type="button"
                className={
                  group.archived
                    ? "constella-info__btn constella-info__btn--secondary"
                    : "constella-info__btn constella-info__btn--danger-ghost"
                }
                disabled={busy}
                onClick={() => setConfirming(true)}
              >
                {group.archived ? (
                  <ArchiveRestore size={14} aria-hidden="true" />
                ) : (
                  <Archive size={14} aria-hidden="true" />
                )}
                <span>{group.archived ? "恢复群" : "归档群"}</span>
              </button>
              <button
                type="button"
                className="constella-info__btn constella-info__btn--ghost"
                disabled
                title="后端暂未提供永久删除命令"
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>删除群（暂未开放）</span>
              </button>
            </div>
          ) : (
            <div
              className="constella-info__confirm"
              role="alertdialog"
              aria-label={group.archived ? "确认恢复群" : "确认归档群"}
            >
              <span>
                {group.archived
                  ? `确定恢复「${group.name}」吗？`
                  : `确定归档「${group.name}」吗？`}
              </span>
              <div className="constella-info__confirm-actions">
                <button
                  type="button"
                  className="constella-info__btn constella-info__btn--ghost"
                  disabled={busy}
                  onClick={() => setConfirming(false)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className={
                    group.archived
                      ? "constella-info__btn constella-info__btn--primary"
                      : "constella-info__btn constella-info__btn--danger"
                  }
                  disabled={busy}
                  onClick={() => void toggleArchive(!group.archived)}
                >
                  {busy ? "处理中…" : group.archived ? "确认恢复" : "确认归档"}
                </button>
              </div>
            </div>
          )}

          {error ? (
            <p className="constella-info__error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}

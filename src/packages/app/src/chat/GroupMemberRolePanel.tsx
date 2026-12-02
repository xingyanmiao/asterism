import { UserMinus, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { MemberBot } from "../constella/MemberBot";
import type { AgentProfile } from "../constella/extensions/types";
import { displayNameForId, inferBotKind } from "./members";
import type { Member } from "./types";

export interface GroupAddMemberPanelProps {
  choices: readonly AgentProfile[];
  busy: boolean;
  light: boolean;
  onAdd: (agentId: string) => void;
  onClose: () => void;
}

export function GroupAddMemberPanel({
  choices,
  busy,
  light,
  onAdd,
  onClose,
}: GroupAddMemberPanelProps) {
  return (
    <div className="constella-info__subpanel">
      <div className="constella-info__subpanel-head">
        <span className="constella-info__subpanel-title">添加成员</span>
        <button
          type="button"
          className="constella-info__icon-btn"
          aria-label="收起添加成员"
          onClick={onClose}
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>
      {choices.length === 0 ? (
        <p className="constella-info__muted">
          本机已安装的 Agent 都已在本群中。
        </p>
      ) : (
        <ul className="constella-info__add-list">
          {choices.map((agent) => {
            const label = displayNameForId(agent.id, agent.name);
            return (
              <li key={agent.id} className="constella-info__add-item">
                <span className="constella-info__add-who">
                  <MemberBot
                    member={{
                      memberId: agent.id,
                      name: label,
                      kind: inferBotKind(agent.id, { name: label }),
                      status: "idle",
                    }}
                    still
                    light={light}
                    size={22}
                  />
                  <span>{label}</span>
                </span>
                <button
                  type="button"
                  className="constella-info__btn constella-info__btn--secondary"
                  disabled={busy}
                  onClick={() => onAdd(agent.id)}
                >
                  加入
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export interface GroupMemberRolePanelProps {
  member: Member;
  effectiveRole: string;
  roleInherited: boolean;
  canEdit: boolean;
  busy: boolean;
  onSaveRole: (role: string) => void;
  onResetRole: () => void;
  onRemoveMember: () => void;
  onClose: () => void;
}

export function GroupMemberRolePanel({
  member,
  effectiveRole,
  roleInherited,
  canEdit,
  busy,
  onSaveRole,
  onResetRole,
  onRemoveMember,
  onClose,
}: GroupMemberRolePanelProps) {
  const roleInputId = useId();
  const [roleDraft, setRoleDraft] = useState(effectiveRole);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    setRoleDraft(effectiveRole);
    setConfirmRemove(false);
  }, [member.id, effectiveRole]);

  const roleDirty = roleDraft !== effectiveRole;
  const commitRole = () => {
    if (canEdit && roleDirty) onSaveRole(roleDraft);
  };

  return (
    <div className="constella-info__subpanel">
      <div className="constella-info__subpanel-head">
        <div className="constella-info__subpanel-title-wrap">
          <span className="constella-info__subpanel-title">
            {displayNameForId(member.id, member.name)}
          </span>
          {roleInherited ? (
            <span className="constella-info__tag constella-info__tag--inherit">
              继承默认
            </span>
          ) : (
            <>
              <span className="constella-info__tag constella-info__tag--override">
                本群覆盖
              </span>
              {canEdit ? (
                <button
                  type="button"
                  className="constella-info__link-btn"
                  onClick={onResetRole}
                >
                  恢复默认
                </button>
              ) : null}
            </>
          )}
        </div>
        <button
          type="button"
          className="constella-info__icon-btn"
          aria-label="收起成员详情"
          onClick={onClose}
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>

      <div className="constella-info__field">
        <div className="constella-info__label-row">
          <label className="constella-info__label" htmlFor={roleInputId}>
            本群分工
          </label>
          {canEdit && roleDirty ? (
            <button
              type="button"
              className="constella-info__mini-save"
              onMouseDown={(event) => event.preventDefault()}
              onClick={commitRole}
            >
              保存分工
            </button>
          ) : null}
        </div>
        <textarea
          id={roleInputId}
          className="constella-info__textarea"
          rows={3}
          value={roleDraft}
          disabled={!canEdit}
          placeholder="描述该成员在本群里的职责边界（AI 只读）…"
          onChange={(event) => setRoleDraft(event.target.value)}
          onBlur={commitRole}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              event.preventDefault();
              commitRole();
            }
          }}
        />
      </div>

      {canEdit ? (
        <div className="constella-info__member-danger">
          {!confirmRemove ? (
            <button
              type="button"
              className="constella-info__btn constella-info__btn--danger-ghost"
              disabled={busy}
              onClick={() => setConfirmRemove(true)}
            >
              <UserMinus size={13} aria-hidden="true" />
              <span>移出本群</span>
            </button>
          ) : (
            <div
              className="constella-info__confirm"
              role="alertdialog"
              aria-label="确认移出成员"
            >
              <span>确定移出该成员？</span>
              <div className="constella-info__confirm-actions">
                <button
                  type="button"
                  className="constella-info__btn constella-info__btn--ghost"
                  disabled={busy}
                  onClick={() => setConfirmRemove(false)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="constella-info__btn constella-info__btn--danger"
                  disabled={busy}
                  onClick={onRemoveMember}
                >
                  确认移出
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

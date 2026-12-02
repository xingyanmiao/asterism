import { useEffect, useId, useState } from "react";

export function AgentRoleSettings({
  value,
  isGroupScope,
  roleOverridden,
  onChange,
  onReset,
}: {
  value: string;
  isGroupScope: boolean;
  roleOverridden: boolean;
  onChange: (role: string) => void;
  onReset: () => void;
}) {
  const roleId = useId();
  const [roleDraft, setRoleDraft] = useState(value);
  useEffect(() => setRoleDraft(value), [value]);
  const roleDirty = roleDraft !== value;
  const commitRoleDraft = () => {
    if (roleDirty) onChange(roleDraft);
  };
  const handleResetRole = () => {
    setRoleDraft(value);
    onReset();
  };
  return (
    <div className="constella-ext__field">
      <div className="constella-ext__label-row">
        <label className="constella-ext__label" htmlFor={roleId}>
          分工说明
        </label>
        <div className="constella-ext__field-state">
          {roleDirty ? (
            <button
              type="button"
              className="constella-ext__mini-save"
              onMouseDown={(e) => {
                // 防止先触发 textarea blur
                e.preventDefault();
              }}
              onClick={commitRoleDraft}
            >
              保存改动
            </button>
          ) : null}
          {isGroupScope ? (
            roleOverridden ? (
              <>
                <span className="constella-ext__override-tag">已覆盖</span>
                <button
                  type="button"
                  className="constella-ext__mini-reset"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleResetRole}
                >
                  恢复默认
                </button>
              </>
            ) : (
              <span className="constella-ext__inherit-tag">沿用默认</span>
            )
          ) : null}
        </div>
      </div>

      <textarea
        id={roleId}
        className="constella-ext__textarea"
        rows={4}
        value={roleDraft}
        data-inherited={
          isGroupScope && !roleOverridden && !roleDirty ? "true" : "false"
        }
        placeholder="描述该 Agent 在星汇中的主要职责与边界（Agent 只读，不可自行修改）…"
        onChange={(e) => setRoleDraft(e.target.value)}
        onBlur={commitRoleDraft}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            commitRoleDraft();
          }
        }}
      />
      <div className="constella-ext__field-hint">
        失焦或按 ⌘↵ 自动保存；此配置存于星汇本地目录，对 Agent 只读。
      </div>
    </div>
  );
}

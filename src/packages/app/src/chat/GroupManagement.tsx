import { useRef, useState } from "react";
import { displayNameForId } from "./members";
import { useProfile } from "../profile/ProfileContext";
import type { Group } from "./types";

export type GroupAction =
  | { action: "create"; name: string; members: string[] }
  | { action: "rename"; id: string; name: string }
  | { action: "add" | "remove"; id: string; member: string }
  | { action: "archive"; id: string; archived: boolean };

export type GroupMutation = (request: GroupAction) => Promise<void>;

export interface GroupAgent {
  id: string;
  name: string;
}

export function GroupManagement({
  group,
  agents,
  mutate,
  close,
}: {
  group?: Group;
  agents?: readonly GroupAgent[];
  mutate: GroupMutation;
  close?: () => void;
}) {
  const { profile } = useProfile();
  const [name, setName] = useState(group?.name ?? "");
  const [members, setMembers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [error, setError] = useState<string>();
  const choices = agents?.filter(
    (agent) => !group?.members.some((member) => member.id === agent.id),
  );

  async function perform(request: GroupAction) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await mutate(request);
      if (request.action === "create") close?.();
    } catch (failure) {
      setError(
        typeof failure === "string" ? failure : "群操作未完成，请稍后重试。",
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  if (group && !group.managed) return <p>此群仅供查看。</p>;

  return (
    <div className="constella-chat-management">
      <fieldset disabled={busy}>
        {group?.archived ? (
          <button
            type="button"
            onClick={() =>
              void perform({ action: "archive", id: group.id, archived: false })
            }
          >
            恢复群
          </button>
        ) : (
          <>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void perform(
                  group
                    ? { action: "rename", id: group.id, name }
                    : { action: "create", name, members },
                );
              }}
            >
              <label>
                群名
                <input
                  className="constella-ext__select"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  required
                />
              </label>
              {!group && (
                <div className="constella-chat-management__members">
                  <span>群成员</span>
                  <span>{profile.nickname}（本人）</span>
                  {(choices ?? []).map((agent) => (
                    <label key={agent.id}>
                      <input
                        type="checkbox"
                        checked={members.includes(agent.id)}
                        onChange={(event) =>
                          setMembers(
                            event.target.checked
                              ? [...members, agent.id]
                              : members.filter((id) => id !== agent.id),
                          )
                        }
                      />
                      {displayNameForId(agent.id, agent.name)}
                    </label>
                  ))}
                  {!agents && <span>正在读取拓展页的 Agent…</span>}
                </div>
              )}
              <button
                type="submit"
                disabled={(!group && !agents) || !name || name === group?.name}
              >
                {group ? "保存群名" : "创建群"}
              </button>
              {close && (
                <button type="button" onClick={close}>
                  取消
                </button>
              )}
            </form>
            {group && (
              <div className="constella-chat-management__members">
                <span>群成员</span>
                {group.members.map((member) => (
                  <div key={member.id}>
                    {displayNameForId(member.id, member.name)}{" "}
                    {!member.isMe && (
                      <button
                        type="button"
                        onClick={() =>
                          void perform({
                            action: "remove",
                            id: group.id,
                            member: member.id,
                          })
                        }
                      >
                        移除
                      </button>
                    )}
                  </div>
                ))}
                {choices?.map((agent) => (
                  <div key={agent.id}>
                    {displayNameForId(agent.id, agent.name)}{" "}
                    <button
                      type="button"
                      onClick={() =>
                        void perform({
                          action: "add",
                          id: group.id,
                          member: agent.id,
                        })
                      }
                    >
                      添加
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    void perform({
                      action: "archive",
                      id: group.id,
                      archived: true,
                    })
                  }
                >
                  归档群
                </button>
              </div>
            )}
          </>
        )}
      </fieldset>
      {busy && <p role="status">正在保存…</p>}
      {error && (
        <p className="constella-chat__error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

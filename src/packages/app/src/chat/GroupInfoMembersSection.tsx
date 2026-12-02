import { Check, Plus, Users } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { MemberBot } from "../constella/MemberBot";
import { findGroupOverride } from "../constella/extensions/helpers";
import type {
  AgentProfile,
  ExtensionsCallbacks,
  GroupOverride,
} from "../constella/extensions/types";
import { useProfile } from "../profile/ProfileContext";
import { UserAvatar } from "../profile/UserAvatar";
import type { GroupAction, GroupMutation } from "./GroupManagement";
import {
  GroupAddMemberPanel,
  GroupMemberRolePanel,
} from "./GroupMemberRolePanel";
import {
  availableAgentsToAdd,
  clearOverrideFields,
  isRoleInherited,
} from "./group-info-helpers";
import { displayNameForId, inferBotKind } from "./members";
import type { Group, Member } from "./types";

export interface GroupInfoMembersSectionProps {
  group: Group;
  agents?: readonly AgentProfile[];
  groupOverrides: readonly GroupOverride[];
  supervisorId?: string | null;
  callbacks: ExtensionsCallbacks;
  mutate: GroupMutation;
  light: boolean;
}

export function GroupInfoMembersSection({
  group,
  agents,
  groupOverrides,
  supervisorId,
  callbacks,
  mutate,
  light,
}: GroupInfoMembersSectionProps) {
  const { profile } = useProfile();
  const nameInputId = useId();
  const [nameDraft, setNameDraft] = useState(group.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [savedName, setSavedName] = useState(false);
  const [addingOpen, setAddingOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    setNameDraft(group.name);
    setSavedName(false);
    setError(undefined);
    setAddingOpen(false);
    setSelectedId(null);
  }, [group.id]);

  useEffect(() => {
    setNameDraft(group.name);
  }, [group.name]);

  const canEdit = Boolean(group.managed && !group.archived);
  const choices = agents ? availableAgentsToAdd(group.members, agents) : [];
  const selectedMember: Member | undefined = group.members.find(
    (member) =>
      member.id === selectedId && !member.isMe && member.id !== "xingyan",
  );
  const selectedAgent = selectedMember
    ? agents?.find((agent) => agent.id === selectedMember.id)
    : undefined;
  const selectedOverrides = selectedMember
    ? findGroupOverride(groupOverrides, group.id, selectedMember.id)
    : undefined;
  const roleInherited = isRoleInherited(selectedOverrides);
  const effectiveRole =
    selectedOverrides?.roleDescription ?? selectedAgent?.roleDescription ?? "";

  async function perform(request: GroupAction) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    setSavedName(false);
    try {
      await mutate(request);
      if (request.action === "rename") setSavedName(true);
      if (request.action === "remove") setSelectedId(null);
    } catch (failure) {
      setError(
        typeof failure === "string" ? failure : "群操作未完成，请稍后重试。",
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const trimmedName = nameDraft.trim();
  const canSaveName =
    canEdit && !busy && trimmedName.length > 0 && trimmedName !== group.name;

  function handleRenameSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canSaveName) return;
    void perform({ action: "rename", id: group.id, name: trimmedName });
  }

  return (
    <section
      className="constella-info__card"
      aria-labelledby="constella-info-members-title"
    >
      <div className="constella-info__card-head">
        <div className="constella-info__card-title-row">
          <Users size={15} aria-hidden="true" />
          <h2
            id="constella-info-members-title"
            className="constella-info__card-title"
          >
            群名和成员
          </h2>
        </div>
        <span className="constella-info__count">
          {group.members.length} 位成员
        </span>
      </div>

      {canEdit ? (
        <form className="constella-info__rename" onSubmit={handleRenameSubmit}>
          <label className="constella-info__sr-only" htmlFor={nameInputId}>
            群名
          </label>
          <input
            id={nameInputId}
            type="text"
            className="constella-info__input"
            value={nameDraft}
            disabled={busy}
            placeholder="输入群名"
            onChange={(event) => {
              setNameDraft(event.target.value);
              setSavedName(false);
              setError(undefined);
            }}
          />
          <button
            type="submit"
            className="constella-info__btn constella-info__btn--primary"
            disabled={!canSaveName}
          >
            {busy ? "保存中…" : "改名"}
          </button>
        </form>
      ) : (
        <div className="constella-info__readonly-name">
          <span>{group.name}</span>
          <span className="constella-info__tag constella-info__tag--inherit">
            {group.archived ? "已归档" : "旧群 · 仅供查看"}
          </span>
        </div>
      )}

      {savedName ? (
        <p className="constella-info__ok" role="status">
          <Check size={13} aria-hidden="true" />
          <span>群名已更新</span>
        </p>
      ) : null}

      <div className="constella-info__member-grid" role="list">
        {group.members.map((member) => {
          const isHuman = Boolean(member.isMe || member.id === "xingyan");
          const label = isHuman
            ? profile.nickname
            : displayNameForId(member.id, member.name);
          const botKind = isHuman ? "other" : inferBotKind(member.id, member);
          const isSelected = !isHuman && selectedMember?.id === member.id;
          const isSup = !isHuman && supervisorId === member.id;
          const hasRoleOverride =
            !isHuman &&
            !isRoleInherited(
              findGroupOverride(groupOverrides, group.id, member.id),
            );
          return (
            <button
              key={member.id}
              type="button"
              role="listitem"
              className="constella-info__member-tile"
              data-selected={isSelected ? "true" : "false"}
              data-human={isHuman ? "true" : "false"}
              disabled={isHuman}
              title={
                isHuman ? `${label}（本人）` : `${label} · 点击查看或调整分工`
              }
              onClick={() => {
                if (isHuman) return;
                setSelectedId((cur) => (cur === member.id ? null : member.id));
                setAddingOpen(false);
              }}
            >
              <span className="constella-info__member-avatar">
                {isHuman ? (
                  <UserAvatar
                    nickname={profile.nickname}
                    avatarDataUrl={profile.avatarDataUrl}
                    size={36}
                  />
                ) : (
                  <MemberBot
                    member={{
                      memberId: member.id,
                      name: label,
                      kind: botKind,
                      status: "idle",
                    }}
                    still
                    light={light}
                    size={34}
                  />
                )}
                {isSup ? (
                  <span className="constella-info__member-dot" title="主管" />
                ) : hasRoleOverride ? (
                  <span
                    className="constella-info__member-dot constella-info__member-dot--role"
                    title="已覆盖本群分工"
                  />
                ) : null}
              </span>
              <span className="constella-info__member-name">{label}</span>
              {isHuman ? (
                <span className="constella-info__member-sub">本人</span>
              ) : isSup ? (
                <span className="constella-info__member-sub">主管</span>
              ) : null}
            </button>
          );
        })}

        {canEdit && (choices.length > 0 || !agents) ? (
          <button
            type="button"
            className="constella-info__member-tile constella-info__member-tile--add"
            aria-expanded={addingOpen}
            disabled={busy || !agents}
            onClick={() => {
              setAddingOpen((open) => !open);
              setSelectedId(null);
            }}
          >
            <span className="constella-info__member-avatar constella-info__member-avatar--add">
              <Plus size={17} aria-hidden="true" />
            </span>
            <span className="constella-info__member-name">添加</span>
          </button>
        ) : null}
      </div>

      {addingOpen && canEdit ? (
        <GroupAddMemberPanel
          choices={choices}
          busy={busy}
          light={light}
          onAdd={(agentId) =>
            void perform({ action: "add", id: group.id, member: agentId })
          }
          onClose={() => setAddingOpen(false)}
        />
      ) : null}

      {selectedMember ? (
        <GroupMemberRolePanel
          member={selectedMember}
          effectiveRole={effectiveRole}
          roleInherited={roleInherited}
          canEdit={canEdit}
          busy={busy}
          onSaveRole={(roleDescription) =>
            callbacks.onUpdateGroupOverride(group.id, selectedMember.id, {
              ...selectedOverrides,
              roleDescription,
            })
          }
          onResetRole={() =>
            callbacks.onUpdateGroupOverride(
              group.id,
              selectedMember.id,
              clearOverrideFields(selectedOverrides, ["roleDescription"]),
            )
          }
          onRemoveMember={() =>
            void perform({
              action: "remove",
              id: group.id,
              member: selectedMember.id,
            })
          }
          onClose={() => setSelectedId(null)}
        />
      ) : (
        <p className="constella-info__hint">
          点选上方 AI 头像可查看或调整在本群的分工与移出。
        </p>
      )}

      {error ? (
        <p className="constella-info__error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}

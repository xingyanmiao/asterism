import { invoke } from "@tauri-apps/api/core";
import { ChatLayout } from "./ChatLayout";
import { RehearsalOverview } from "./RehearsalOverview";
import { MemberBot, useBotAnimation } from "../constella/MemberBot";
import { memberProgress, type DispatchActivity } from "../constella/rehearsal";
import { StatusStrip } from "../constella/status-strip";
import type { AgentProgress } from "../constella/overview/types";
import type { Group, Member, Message } from "./types";
import { useEffect, useRef, useState, type ReactNode } from "react";

import {
  GroupManagement,
  type GroupAgent,
  type GroupMutation,
} from "./GroupManagement";
import { SendComposer, type Draft } from "./SendComposer";
import { displayNameForId } from "./members";
import { useProfile } from "../profile/ProfileContext";

import {
  recipientMembers,
  recipientRequest,
  selectRecipient,
} from "./recipients";

const LAST_GROUP_KEY = "constella.chat.lastGroup";

interface SendResult {
  id: string;
  sent: string[];
  unsent: Record<string, string>;
  uncertain: string[];
}
const EMPTY_DRAFT: Draft = { body: "", recipients: [] };

interface Snapshot {
  groups: Group[];
  activeGroupId: string | null;
  participants: Member[];
  messages: Message[];
  notice?: string;
  supervisorId?: string | null;
}

export function ChatWindow({
  active = true,
  light = false,
  renderSettings,
  onOpenSettings,
  onGroupsChange,
  headerAction,
  activities,
  agents,
}: {
  active?: boolean;
  light?: boolean;
  headerAction?: ReactNode;
  activities?: readonly DispatchActivity[];
  onOpenSettings?: () => void;
  onGroupsChange?: (
    groups: readonly Group[],
    activeGroupId: string | null,
  ) => void;
  renderSettings?: (
    group: Group | undefined,
    mutate: GroupMutation,
  ) => ReactNode;
  agents?: readonly GroupAgent[];
}) {
  useProfile();
  const animateBots = useBotAnimation(active && !renderSettings);
  const renderBot = (member: AgentProgress, animate = true) => (
    <MemberBot member={member} enabled={animateBots && animate} light={light} />
  );
  // Open the group used last time; with none remembered, the one with the
  // newest message (picked once the first snapshot arrives).
  const [selected, setSelectedState] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_GROUP_KEY);
    } catch {
      return null;
    }
  });
  const setSelected = (id: string | null) => {
    setSelectedState(id);
    try {
      if (id) localStorage.setItem(LAST_GROUP_KEY, id);
    } catch {
      // Storage unavailable: the choice just is not remembered.
    }
  };
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [error, setError] = useState<string>();

  const [revision, setRevision] = useState(0);
  const [creating, setCreating] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const sending = useRef(false);
  const [drag, setDrag] = useState<{ group: string; id: string }>();
  const refreshNow = () => setRevision((value) => value + 1);
  const updateDraft = (id: string, draft: Draft) => {
    setDrafts((current) => ({ ...current, [id]: draft }));
  };

  const mutate: GroupMutation = async (request) => {
    try {
      const result = await invoke<SendResult>("constella_chat_mutate", {
        request,
      });
      if (request.action === "create") setSelected(result.id);
    } finally {
      refreshNow();
    }
  };

  async function send(group: Group, draft: Draft, retry: boolean) {
    if (
      sending.current ||
      snapshot?.activeGroupId !== group.id ||
      !group.managed ||
      group.archived
    )
      return;
    sending.current = true;
    const batch = draft.batch ?? crypto.randomUUID();
    const outgoing = { ...draft, batch };
    updateDraft(group.id, { ...outgoing, busy: true, error: undefined });
    try {
      const result = await invoke<SendResult>("constella_chat_mutate", {
        request: {
          action: "send",
          id: group.id,
          batch,
          body: draft.body,
          ...recipientRequest(draft.recipients),
          retry,
        },
      });
      const pending = Object.entries(result.unsent);
      if (!pending.length && !result.uncertain.length) {
        updateDraft(group.id, EMPTY_DRAFT);
      } else {
        const lines = [
          result.sent.length
            ? `已发出：${result.sent.map((id) => displayNameForId(id)).join("、")}`
            : "",
          ...pending.map(
            ([name, reason]) => `未发给 ${displayNameForId(name)}：${reason}`,
          ),
          result.uncertain.length
            ? `无法确认是否已发给 ${result.uncertain.map((id) => displayNameForId(id)).join("、")}，本批次不会再次发给这些成员。`
            : "",
        ];
        updateDraft(group.id, {
          ...outgoing,
          busy: false,
          canRetry: pending.length > 0,
          error: lines.filter(Boolean).join("\n"),
        });
      }
    } catch (failure) {
      updateDraft(group.id, {
        ...outgoing,
        busy: false,
        error:
          typeof failure === "string"
            ? failure
            : "发送未完成，请查看群聊后重试。",
        canRetry: true,
      });
    } finally {
      sending.current = false;
      refreshNow();
    }
  }

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    setError(undefined);

    async function refresh() {
      try {
        const data = await invoke<Snapshot>("constella_chat_snapshot", {
          selected,
        });
        if (!stopped) {
          setSnapshot(data);
          const known = data.groups.some(
            (g) => g.id === selected && !g.archived,
          );
          if (!known) {
            const newest = data.groups
              .filter((g) => !g.archived && g.lastMessageAt)
              .sort((a, b) =>
                (b.lastMessageAt ?? "").localeCompare(a.lastMessageAt ?? ""),
              )[0];
            if (newest && newest.id !== data.activeGroupId)
              setSelected(newest.id);
          }
          setError(undefined);
        }
      } catch (failure) {
        if (!stopped) {
          setError(
            typeof failure === "string"
              ? failure
              : "暂时无法读取群聊，星汇会自动重试。",
          );
        }
      } finally {
        if (!stopped) timer = setTimeout(refresh, 3000);
      }
    }

    void refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [active, selected, revision]);

  useEffect(() => {
    if (!snapshot) return;
    onGroupsChange?.(snapshot.groups, snapshot.activeGroupId);
  }, [snapshot, onGroupsChange]);

  const loading =
    !error &&
    (!snapshot ||
      (selected !== null &&
        snapshot.activeGroupId !== selected &&
        snapshot.groups.some((g) => g.id === selected)));
  const notice = error ?? (loading ? "正在读取群聊…" : snapshot?.notice);
  const groupId = loading ? null : (snapshot?.activeGroupId ?? null);
  const draft =
    groupId && Object.hasOwn(drafts, groupId) ? drafts[groupId] : EMPTY_DRAFT;

  if (renderSettings) {
    const current = snapshot?.groups.find((group) => group.id === groupId);
    return renderSettings(loading || error ? undefined : current, mutate);
  }

  return (
    <main style={{ height: "100%", display: "flex", flexDirection: "column" }}>
      {notice && (
        <p
          role={error || snapshot?.notice ? "alert" : "status"}
          style={{ padding: "8px 16px", margin: 0 }}
        >
          {notice}
        </p>
      )}
      <div style={{ flex: 1, minHeight: 0 }}>
        <ChatLayout
          light={light}
          groups={snapshot?.groups ?? []}
          activeGroupId={groupId}
          members={loading ? [] : (snapshot?.participants ?? [])}
          messages={loading ? [] : (snapshot?.messages ?? [])}
          onOpenSettings={onOpenSettings}
          headerAction={headerAction}
          renderOverview={(group) => (
            <RehearsalOverview
              key={group.id}
              group={group.id}
              renderAgentIcon={renderBot}
              messages={snapshot?.messages ?? []}
              agents={memberProgress(
                snapshot?.participants ?? [],
                snapshot?.supervisorId,
                activities?.filter((activity) => activity.group === group.id),
              )}
            />
          )}
          renderStatusStrip={(group, overviewOpen) => {
            const editable =
              group.managed && !group.archived && !error && !draft.batch;
            return (
              <StatusStrip
                key={group.id}
                members={memberProgress(
                  recipientMembers(group.members),
                  snapshot?.supervisorId,
                  activities?.filter((activity) => activity.group === group.id),
                )}
                onDragMember={
                  editable
                    ? (id) => setDrag(id ? { group: group.id, id } : undefined)
                    : undefined
                }
                onAddressMember={
                  editable
                    ? (id) => {
                        const recipients = selectRecipient(
                          draft.recipients,
                          group.members,
                          id,
                        );
                        updateDraft(group.id, { ...draft, recipients });
                      }
                    : undefined
                }
                renderIcon={(member, index) =>
                  renderBot(member, !overviewOpen && index < 6)
                }
              />
            );
          }}
          callbacks={{
            onSelectGroup: setSelected,
            onSend: () => {},
            onOpenMessage: () => {},
          }}
          onCreateGroup={() => setCreating(true)}
          renderComposer={(group) => (
            <SendComposer
              key={group.id}
              draggedId={drag?.group === group.id ? drag.id : undefined}
              group={group}
              draft={draft}
              update={(next) => updateDraft(group.id, next)}
              send={(retry) => void send(group, draft, retry)}
              disabled={!!error || !group.managed || group.archived === true}
            />
          )}
          readOnly
        />
      </div>
      {creating && (
        <div
          className="constella-chat-create constella-ext"
          role="dialog"
          aria-modal="true"
          aria-labelledby="constella-new-group"
        >
          <div className="constella-chat-create__panel">
            <h2 id="constella-new-group">新建群</h2>
            <GroupManagement
              agents={agents}
              mutate={mutate}
              close={() => setCreating(false)}
            />
          </div>
        </div>
      )}
    </main>
  );
}

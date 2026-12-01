import { formatListTime, groupAvatarTone, groupInitials } from "./format";
import type { Group } from "./types";

export interface GroupListProps {
  groups: readonly Group[];
  activeGroupId: string | null;
  onSelectGroup: (groupId: string) => void;
}

function ConstellaMark() {
  return (
    <svg
      className="constella-chat__brand-mark"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M8 1.5L9.55 6.45L14.5 8L9.55 9.55L8 14.5L6.45 9.55L1.5 8L6.45 6.45L8 1.5Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function GroupList({
  groups,
  activeGroupId,
  onSelectGroup,
}: GroupListProps) {
  return (
    <div className="constella-chat__side" data-slot="group-list">
      <div className="constella-chat__header constella-chat__side-header">
        <ConstellaMark />
        <div className="constella-chat__header-title">星汇 · 群聊</div>
      </div>
      <div className="constella-chat__scroll">
        {groups.length === 0 ? (
          <div className="constella-chat__empty">
            <div className="constella-chat__empty-title">还没有群</div>
            <div className="constella-chat__empty-sub">
              创建或加入一个星汇频道即可开始协作
            </div>
          </div>
        ) : (
          <div className="constella-chat__group-list">
            {groups.map((g) => {
              const isEmptyGroup = !g.lastMessageAt;
              return (
                <button
                  key={g.id}
                  type="button"
                  className="constella-chat__group"
                  data-active={g.id === activeGroupId ? "true" : "false"}
                  onClick={() => onSelectGroup(g.id)}
                >
                  <span
                    className="constella-chat__group-avatar"
                    data-tone={groupAvatarTone(g.id)}
                    aria-hidden="true"
                  >
                    {groupInitials(g.name)}
                  </span>
                  <span className="constella-chat__group-meta">
                    <span className="constella-chat__group-top">
                      <span className="constella-chat__group-name">{g.name}</span>
                      {g.lastMessageAt ? (
                        <span className="constella-chat__group-time">
                          {formatListTime(g.lastMessageAt)}
                        </span>
                      ) : null}
                    </span>
                    <span className="constella-chat__group-bottom">
                      <span
                        className="constella-chat__group-preview"
                        data-muted-empty={isEmptyGroup ? "true" : "false"}
                      >
                        {g.lastPreview ?? `${g.members.length} 位成员`}
                      </span>
                      {g.unread > 0 ? (
                        <span className="constella-chat__unread">
                          {g.unread > 99 ? "99+" : g.unread}
                        </span>
                      ) : null}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

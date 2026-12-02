import { Info, MessageSquare, Search } from "lucide-react";
import * as React from "react";
import { Composer } from "./Composer";
import { groupAvatarTone, groupInitials } from "./format";
import { GroupList } from "./GroupList";
import { MessageList } from "./MessageList";
import { GroupInfoDrawerContext } from "./group-info-context";
import type { ChatCallbacks, Group, Member, Message } from "./types";
import "./chat.css";
import "./chat-overview.css";
import "./group-info-drawer.css";

const NARROW_PX = 1080;

export interface ChatLayoutProps {
  groups: readonly Group[];
  activeGroupId: string | null;
  messages: readonly Message[];
  renderOverview?: (group: Group) => React.ReactNode;
  renderStatusStrip?: (group: Group, overviewOpen: boolean) => React.ReactNode;
  onOpenGroupInfo?: () => void;
  groupInfoOpen?: boolean;
  groupInfo?: React.ReactNode;
  headerAction?: React.ReactNode;
  callbacks: ChatCallbacks;
  /** Override members; default = active group's members. */
  members?: readonly Member[];
  className?: string;
  readOnly?: boolean;
  onCreateGroup?: () => void;
  renderComposer?: (group: Group) => React.ReactNode;
  /** Force chat dark tokens regardless of host theme. */
  dark?: boolean;
  /** Whether host UI is in light mode (for inline bot marks). */
  light?: boolean;
  /** External highlight (optional); flow clicks also drive internal highlight. */
  highlightMessageId?: string | null;
}

export function ChatLayout({
  groups,
  activeGroupId,
  messages,
  renderOverview,
  renderStatusStrip,
  onOpenGroupInfo,
  groupInfoOpen = false,
  groupInfo,
  headerAction,
  callbacks,
  members: membersProp,
  className,
  readOnly = false,
  onCreateGroup,
  renderComposer,
  dark = false,
  light,
  highlightMessageId = null,
}: ChatLayoutProps) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = React.useState(false);
  const [overviewGroup, setOverviewGroup] = React.useState<string>();
  const menu = React.useRef<HTMLDetailsElement>(null);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [localHighlight, setLocalHighlight] = React.useState<string | null>(
    null,
  );
  const closeGroupInfoRef = React.useRef<(() => void) | null>(null);
  const registerGroupInfoClose = React.useCallback(
    (close: (() => void) | null) => {
      closeGroupInfoRef.current = close;
    },
    [],
  );

  const activeGroup = groups.find((g) => g.id === activeGroupId) ?? null;
  const members = membersProp ?? activeGroup?.members ?? [];
  const showGroupInfo = Boolean(groupInfoOpen && groupInfo);
  const drawerContext = React.useMemo(
    () => ({
      narrow,
      light: light ?? !dark,
      registerClose: registerGroupInfoClose,
    }),
    [narrow, light, dark, registerGroupInfoClose],
  );

  React.useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? el.clientWidth;
      setNarrow(w < NARROW_PX);
    });
    ro.observe(el);
    setNarrow(el.clientWidth < NARROW_PX);
    return () => ro.disconnect();
  }, []);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;
      if (!meta || e.key.toLowerCase() !== "f") return;
      e.preventDefault();
      if (e.shiftKey) {
        if (activeGroupId)
          setOverviewGroup((id) =>
            id === activeGroupId ? undefined : activeGroupId,
          );
        return;
      }
      setSearchOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeGroupId]);

  React.useEffect(() => {
    if (highlightMessageId) setLocalHighlight(highlightMessageId);
  }, [highlightMessageId]);

  const onSearchRef = React.useRef(callbacks.onSearch);
  React.useEffect(() => {
    onSearchRef.current = callbacks.onSearch;
  }, [callbacks.onSearch]);

  React.useEffect(() => {
    if (!activeGroupId || !onSearchRef.current) return;
    onSearchRef.current(activeGroupId, searchQuery);
  }, [activeGroupId, searchQuery]);

  const rootClass = [
    "constella-chat",
    dark ? "constella-chat--dark" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");
  const toggleGroupInfo = () => {
    if (showGroupInfo && closeGroupInfoRef.current) {
      closeGroupInfoRef.current();
    } else {
      setOverviewGroup(undefined);
      onOpenGroupInfo?.();
    }
  };

  return (
    <div ref={rootRef} className={rootClass} data-slot="chat-layout">
      <div
        className="constella-chat__shell"
        data-narrow={narrow ? "true" : "false"}
        data-info-open={showGroupInfo ? "true" : "false"}
      >
        <GroupList
          groups={groups}
          activeGroupId={activeGroupId}
          onSelectGroup={callbacks.onSelectGroup}
          onCreateGroup={onCreateGroup}
        />

        <div className="constella-chat__main">
          <div className="constella-chat__header constella-chat__main-header">
            {activeGroup ? (
              <span
                className="constella-chat__header-avatar"
                data-tone={groupAvatarTone(activeGroup.id)}
                aria-hidden="true"
              >
                {groupInitials(activeGroup.name)}
              </span>
            ) : null}
            <div className="constella-chat__header-info">
              <div className="constella-chat__header-title">
                {activeGroup?.name ?? "选择一个群"}
              </div>
              {activeGroup ? (
                <div className="constella-chat__header-sub">
                  {activeGroup.members.length} 位成员
                </div>
              ) : null}
            </div>
            <div className="constella-chat__header-actions">
              <button
                type="button"
                className="constella-chat__icon-btn"
                data-active={searchOpen ? "true" : "false"}
                aria-label="搜索消息"
                title="搜索 (⌘F)"
                onClick={() => setSearchOpen((v) => !v)}
              >
                <Search size={15} />
              </button>
              {headerAction}
              {activeGroup && onOpenGroupInfo && (
                <button
                  type="button"
                  className="constella-chat__info-btn"
                  data-active={showGroupInfo ? "true" : "false"}
                  aria-expanded={showGroupInfo}
                  onClick={toggleGroupInfo}
                >
                  <Info size={14} aria-hidden="true" />
                  <span>群信息</span>
                </button>
              )}
              {activeGroup && (
                <details ref={menu} className="constella-chat__group-menu">
                  <summary
                    className="constella-chat__icon-btn"
                    aria-label="群聊菜单"
                  >
                    ⋯
                  </summary>
                  <div>
                    <button
                      type="button"
                      onClick={() => {
                        if (menu.current) menu.current.open = false;
                        closeGroupInfoRef.current?.();
                        setOverviewGroup(activeGroup.id);
                      }}
                    >
                      总览
                    </button>
                  </div>
                </details>
              )}
            </div>
          </div>

          {activeGroupId ? (
            <>
              <MessageList
                compactHandoffs={Boolean(activeGroup?.managed)}
                groupId={activeGroupId}
                groupMembers={activeGroup?.members}
                light={light ?? !dark}
                messages={messages}
                members={members}
                searchQuery={searchQuery}
                onSearchQueryChange={setSearchQuery}
                searchOpen={searchOpen}
                onSearchOpenChange={setSearchOpen}
                highlightMessageId={localHighlight}
                onHighlightConsumed={() => setLocalHighlight(null)}
                emptyLabel={
                  activeGroup && activeGroup.members.length > 0
                    ? readOnly
                      ? "还没有消息"
                      : "还没有消息，打个招呼吧"
                    : "空群"
                }
              />
              {activeGroup && renderComposer ? (
                renderComposer(activeGroup)
              ) : (
                <Composer
                  groupId={activeGroupId}
                  members={members}
                  onSend={callbacks.onSend}
                  disabled={readOnly}
                  placeholder={readOnly ? "此群仅供查看" : undefined}
                />
              )}
              {activeGroup &&
                renderStatusStrip?.(
                  activeGroup,
                  overviewGroup === activeGroup.id,
                )}
            </>
          ) : (
            <div className="constella-chat__empty constella-chat__empty--full">
              <div className="constella-chat__empty-icon" aria-hidden="true">
                <MessageSquare size={22} />
              </div>
              <div className="constella-chat__empty-title">
                从左侧选择一个群开始
              </div>
            </div>
          )}
        </div>

        {showGroupInfo && (
          <GroupInfoDrawerContext.Provider value={drawerContext}>
            {narrow && (
              <button
                type="button"
                className="constella-chat__drawer-backdrop"
                aria-label="关闭群信息"
                onClick={() => closeGroupInfoRef.current?.()}
              />
            )}
            <div
              className="constella-chat__info-slot"
              data-narrow={String(narrow)}
            >
              {groupInfo}
            </div>
          </GroupInfoDrawerContext.Provider>
        )}

        {activeGroup && overviewGroup === activeGroup.id && (
          <>
            <button
              type="button"
              className="constella-chat__drawer-backdrop"
              aria-label="关闭总览"
              onClick={() => setOverviewGroup(undefined)}
            />
            <aside
              className="constella-chat__drawer constella-chat__overview"
              aria-label="总览"
            >
              <header>
                <strong>任务总览</strong>
                <button
                  type="button"
                  onClick={() => setOverviewGroup(undefined)}
                >
                  关闭
                </button>
              </header>
              {renderOverview?.(activeGroup) ?? <p>暂无演练记录。</p>}
            </aside>
          </>
        )}
      </div>
    </div>
  );
}

import { GitBranch, MessageSquare, Search } from "lucide-react";
import * as React from "react";
import { Composer } from "./Composer";
import { FlowPanel, type FlowViewMode } from "./FlowPanel";
import { groupAvatarTone, groupInitials } from "./format";
import { GroupList } from "./GroupList";
import { MessageList } from "./MessageList";
import type { ChatCallbacks, FlowNode, Group, Member, Message } from "./types";
import "./chat.css";

const NARROW_PX = 1080;

export interface ChatLayoutProps {
  groups: readonly Group[];
  activeGroupId: string | null;
  messages: readonly Message[];
  flowNodes: readonly FlowNode[];
  callbacks: ChatCallbacks;
  /** Override members; default = active group's members. */
  members?: readonly Member[];
  className?: string;
  readOnly?: boolean;
  onCreateGroup?: () => void;
  renderComposer?: (group: Group) => React.ReactNode;
  /** Force chat dark tokens regardless of host theme. */
  dark?: boolean;
  defaultFlowOpen?: boolean;
  /** External highlight (optional); flow clicks also drive internal highlight. */
  highlightMessageId?: string | null;
}

export function ChatLayout({
  groups,
  activeGroupId,
  messages,
  flowNodes,
  callbacks,
  members: membersProp,
  className,
  readOnly = false,
  onCreateGroup,
  renderComposer,
  dark = false,
  defaultFlowOpen = true,
  highlightMessageId = null,
}: ChatLayoutProps) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = React.useState(false);
  const [flowOpen, setFlowOpen] = React.useState(defaultFlowOpen);
  const [flowMode, setFlowMode] = React.useState<FlowViewMode>("main");
  const [lockLatest, setLockLatest] = React.useState(true);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [localHighlight, setLocalHighlight] = React.useState<string | null>(
    null,
  );

  const activeGroup = groups.find((g) => g.id === activeGroupId) ?? null;
  const members = membersProp ?? activeGroup?.members ?? [];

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
        setFlowOpen((v) => !v);
        return;
      }
      setSearchOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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

  const onOpenMessage = React.useCallback(
    (messageId: string) => {
      setLocalHighlight(messageId);
      if (narrow) setFlowOpen(false);
      callbacks.onOpenMessage(messageId);
    },
    [callbacks, narrow],
  );

  const flowVisible = flowOpen;
  const useDrawer = narrow && flowVisible;
  const dockCollapsed = !narrow && !flowVisible;

  const hasActiveFlowPulse = flowNodes.some(
    (n) =>
      n.state === "running" ||
      n.state === "needs-approval" ||
      n.state === "blocked",
  );

  const flowProps = {
    nodes: flowNodes,
    members,
    onOpenMessage,
    mode: flowMode,
    onModeChange: setFlowMode,
    lockLatest,
    onLockLatestChange: setLockLatest,
  };

  const rootClass = [
    "constella-chat",
    dark ? "constella-chat--dark" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div ref={rootRef} className={rootClass} data-slot="chat-layout">
      <div
        className="constella-chat__shell"
        data-narrow={narrow ? "true" : "false"}
        data-flow={dockCollapsed ? "collapsed" : "open"}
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
              <button
                type="button"
                className="constella-chat__icon-btn"
                data-active={flowVisible ? "true" : "false"}
                data-pulse={
                  !flowVisible && hasActiveFlowPulse ? "true" : "false"
                }
                aria-label="流程图"
                title="流程图 (⌘⇧F)"
                onClick={() => setFlowOpen((v) => !v)}
              >
                <GitBranch size={15} />
              </button>
            </div>
          </div>

          {activeGroupId ? (
            <>
              <MessageList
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
            </>
          ) : (
            <div className="constella-chat__empty constella-chat__empty--full">
              <div className="constella-chat__empty-icon" aria-hidden="true">
                <MessageSquare size={22} />
              </div>
              <div className="constella-chat__empty-title">
                从左侧选择一个群开始
              </div>
              <div className="constella-chat__empty-sub">
                查看实时对话与右侧任务协作流程图
              </div>
            </div>
          )}
        </div>

        {!narrow ? (
          <div className="constella-chat__flow constella-chat__flow-slot">
            {/* Keep mounted when collapsed; mode/lock state lives in ChatLayout. */}
            <div
              className="constella-chat__flow-inner"
              style={{ display: flowVisible ? "flex" : "none" }}
            >
              <FlowPanel {...flowProps} />
            </div>
          </div>
        ) : null}

        {useDrawer ? (
          <>
            <button
              type="button"
              className="constella-chat__drawer-backdrop"
              aria-label="关闭流程图"
              onClick={() => setFlowOpen(false)}
            />
            <div className="constella-chat__drawer">
              <FlowPanel {...flowProps} onClose={() => setFlowOpen(false)} />
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

import { MessageSquare, Search, X } from "lucide-react";
import * as React from "react";
import { useProfile } from "../profile/ProfileContext";
import { MessageRow } from "./MessageRow";
import { HandoffBubble } from "./HandoffBubble";
import { handoffLine } from "./handoff";
import { formatDayLabel } from "./format";
import { groupRuns } from "./runs";
import { memberById } from "./members";
import { recipientMembers } from "./recipients";
import type { Member, Message } from "./types";

const NEAR_BOTTOM_PX = 40;

export interface MessageListProps {
  messages: readonly Message[];
  compactHandoffs?: boolean;
  members: readonly Member[];
  /** Active group id (resets sticky-bottom scroll on group switch). */
  groupId?: string | null;
  /** Current active group's members for "all agents" detection. */
  groupMembers?: readonly Member[];
  /** Whether host UI is in light mode (for inline bot marks). */
  light?: boolean;
  /** Controlled search query for ⌘F highlight. */
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
  /** When set, scroll to and pulse this message (from flow click). */
  highlightMessageId?: string | null;
  onHighlightConsumed?: () => void;
  /** Show the inline search bar (ChatLayout toggles via ⌘F). */
  searchOpen?: boolean;
  onSearchOpenChange?: (open: boolean) => void;
  emptyLabel?: string;
}

export function MessageList({
  messages,
  compactHandoffs = false,
  members,
  groupId = null,
  groupMembers,
  light = false,
  searchQuery = "",
  onSearchQueryChange,
  highlightMessageId = null,
  onHighlightConsumed,
  searchOpen = false,
  onSearchOpenChange,
  emptyLabel = "还没有消息，打个招呼吧",
}: MessageListProps) {
  const scrollerRef = React.useRef<HTMLDivElement>(null);
  const contentRef = React.useRef<HTMLDivElement>(null);
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const stickToBottomRef = React.useRef(true);
  const lastScrollTopRef = React.useRef(0);
  const lastClientHeightRef = React.useRef(0);
  const lastScrollHeightRef = React.useRef(0);
  const prevGroupIdRef = React.useRef(groupId);
  const [pulsingId, setPulsingId] = React.useState<string | null>(null);
  const { profile } = useProfile();
  const [avatarFailed, setAvatarFailed] = React.useState(false);

  React.useEffect(() => {
    setAvatarFailed(false);
  }, [profile.avatarDataUrl]);

  const customUserAvatar =
    profile.avatarDataUrl && !avatarFailed ? profile.avatarDataUrl : null;

  const scrollToBottom = React.useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    lastScrollTopRef.current = el.scrollTop;
    lastClientHeightRef.current = el.clientHeight;
    lastScrollHeightRef.current = el.scrollHeight;
  }, []);

  const handleScroll = React.useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const { scrollTop, clientHeight, scrollHeight } = el;
    const distanceFromBottom = scrollHeight - scrollTop - clientHeight;
    if (distanceFromBottom <= NEAR_BOTTOM_PX) {
      stickToBottomRef.current = true;
    } else if (
      scrollTop < lastScrollTopRef.current - 1 ||
      (clientHeight === lastClientHeightRef.current &&
        scrollHeight === lastScrollHeightRef.current)
    ) {
      stickToBottomRef.current = false;
    }
    lastScrollTopRef.current = scrollTop;
    lastClientHeightRef.current = clientHeight;
    lastScrollHeightRef.current = scrollHeight;
  }, []);

  React.useEffect(() => {
    if (!highlightMessageId) return;
    const el = scrollerRef.current?.querySelector(
      `[data-message-id="${CSS.escape(highlightMessageId)}"]`,
    );
    if (el instanceof HTMLElement) {
      stickToBottomRef.current = false;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setPulsingId(highlightMessageId);
      const t = window.setTimeout(() => {
        setPulsingId((cur) => (cur === highlightMessageId ? null : cur));
        onHighlightConsumed?.();
      }, 1200);
      return () => window.clearTimeout(t);
    }
    onHighlightConsumed?.();
    return undefined;
  }, [highlightMessageId, onHighlightConsumed, messages]);

  React.useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    }
  }, [searchOpen]);

  const sorted = React.useMemo(
    () =>
      [...messages].sort(
        (a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime(),
      ),
    [messages],
  );

  const hasMessages = sorted.length > 0;

  React.useLayoutEffect(() => {
    if (groupId !== prevGroupIdRef.current) {
      prevGroupIdRef.current = groupId;
      stickToBottomRef.current = true;
    }
    if (stickToBottomRef.current && !highlightMessageId) {
      scrollToBottom();
    }
  }, [sorted, groupId, highlightMessageId, scrollToBottom]);

  React.useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (stickToBottomRef.current) {
        scrollToBottom();
      } else {
        lastClientHeightRef.current = scroller.clientHeight;
        lastScrollHeightRef.current = scroller.scrollHeight;
      }
    });
    ro.observe(scroller);
    if (contentRef.current) ro.observe(contentRef.current);
    return () => ro.disconnect();
  }, [hasMessages, scrollToBottom]);

  const allAgentIds = React.useMemo(
    () => recipientMembers(groupMembers ?? members).map((m) => m.id),
    [groupMembers, members],
  );

  const lines = React.useMemo(
    () =>
      new Map(
        compactHandoffs
          ? sorted.map((message) => [
              message.id,
              groupId &&
              message.body
                .split(/\r?\n/u)
                .some((line) => line.startsWith("⟦附件："))
                ? undefined
                : handoffLine(message, members),
            ])
          : [],
      ),
    [compactHandoffs, sorted, members, groupId],
  );

  const runs = React.useMemo(
    () =>
      groupRuns(sorted, {
        isHandoff: (message) => Boolean(lines.get(message.id)),
      }),
    [sorted, lines],
  );

  const matchCount = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return 0;
    return sorted.filter((m) =>
      (lines.get(m.id) ?? m.body).toLowerCase().includes(q),
    ).length;
  }, [sorted, searchQuery, lines]);

  return (
    <div className="constella-chat__msg-wrap" data-slot="message-list">
      {searchOpen ? (
        <div className="constella-chat__search-bar">
          <Search
            size={14}
            className="constella-chat__search-icon"
            aria-hidden="true"
          />
          <input
            ref={searchInputRef}
            value={searchQuery}
            placeholder="搜索消息…"
            aria-label="搜索消息"
            onChange={(e) => onSearchQueryChange?.(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                onSearchOpenChange?.(false);
                onSearchQueryChange?.("");
              }
            }}
          />
          {searchQuery.trim().length > 0 ? (
            <span className="constella-chat__search-count">
              {matchCount} 条匹配
            </span>
          ) : null}
          <button
            type="button"
            className="constella-chat__icon-btn"
            aria-label="关闭搜索"
            onClick={() => {
              onSearchOpenChange?.(false);
              onSearchQueryChange?.("");
            }}
          >
            <X size={14} />
          </button>
        </div>
      ) : null}

      <div
        className="constella-chat__scroll"
        ref={scrollerRef}
        onScroll={handleScroll}
      >
        {sorted.length === 0 ? (
          <div className="constella-chat__empty constella-chat__empty--full">
            <div className="constella-chat__empty-icon" aria-hidden="true">
              <MessageSquare size={22} />
            </div>
            <div className="constella-chat__empty-title">{emptyLabel}</div>
            <div className="constella-chat__empty-sub">
              在下方选择收件人并输入消息，右侧流程图会实时同步进展
            </div>
          </div>
        ) : (
          <div className="constella-chat__messages" ref={contentRef}>
            {runs.map(({ message: msg, isFirstInRun, showDay, position }) => {
              const day = showDay && (
                <div className="constella-chat__day">
                  {formatDayLabel(msg.sentAt)}
                </div>
              );
              const line = lines.get(msg.id);

              if (line) {
                return (
                  <React.Fragment key={msg.id}>
                    {day}
                    <HandoffBubble
                      message={msg}
                      member={memberById(members, msg.from)}
                      line={line}
                      searchQuery={searchQuery}
                      light={light}
                      isFirstInRun={isFirstInRun}
                    />
                  </React.Fragment>
                );
              }
              return (
                <React.Fragment key={msg.id}>
                  {day}
                  <MessageRow
                    msg={msg}
                    members={members}
                    groupId={groupId}
                    allAgentIds={allAgentIds}
                    light={light}
                    searchQuery={searchQuery}
                    pulsingId={pulsingId}
                    customUserAvatar={customUserAvatar}
                    onAvatarError={() => setAvatarFailed(true)}
                    isFirstInRun={isFirstInRun}
                    position={position}
                  />
                </React.Fragment>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

import { AlertCircle, Clock, MessageSquare, Search, X } from "lucide-react";
import * as React from "react";
import { MemberBot } from "../constella/MemberBot";
import { useProfile } from "../profile/ProfileContext";
import { HandoffBubble } from "./HandoffBubble";
import { handoffLine } from "./handoff";
import { formatClock, formatDayLabel, highlightText } from "./format";
import { groupRuns } from "./runs";
import {
  inferBotKind,
  isOwnMember,
  kindColorClass,
  memberById,
  memberDisplayName,
} from "./members";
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
          ? sorted.map((message) => [message.id, handoffLine(message, members)])
          : [],
      ),
    [compactHandoffs, sorted, members],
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
              const mine = isOwnMember(members, msg.from);
              const member = memberById(members, msg.from);
              const line = lines.get(msg.id);
              const day = showDay && (
                <div className="constella-chat__day">
                  {formatDayLabel(msg.sentAt)}
                </div>
              );
              if (line) {
                return (
                  <React.Fragment key={msg.id}>
                    {day}
                    <HandoffBubble
                      message={msg}
                      member={member}
                      line={line}
                      searchQuery={searchQuery}
                      light={light}
                      isFirstInRun={isFirstInRun}
                    />
                  </React.Fragment>
                );
              }
              const body = msg.body;
              const parts = highlightText(body, searchQuery);
              const showSender = !mine && isFirstInRun;
              const senderName = memberDisplayName(members, msg.from);
              const isToAllAgents =
                msg.to.length > 0 &&
                allAgentIds.length > 1 &&
                allAgentIds.every((id) => msg.to.includes(id));
              const otherAgentIds = allAgentIds.filter((id) => id !== msg.from);
              const isAgentToAll =
                !mine &&
                msg.to.length > 0 &&
                otherAgentIds.length > 0 &&
                otherAgentIds.every((id) => msg.to.includes(id)) &&
                msg.to.some((id) => isOwnMember(members, id));
              const targetNames =
                msg.to.length > 0
                  ? msg.to
                      .map((id) => memberDisplayName(members, id))
                      .join("、")
                  : null;
              const isFailed = msg.status === "failed";
              const isSending = msg.status === "sending";
              const botKind = mine ? "other" : inferBotKind(msg.from, member);
              const senderKind =
                member?.kind && member.kind !== "other"
                  ? member.kind
                  : botKind;

              const bubbleRow = (
                <div className="constella-chat__bubble-row">
                  {mine && isFailed ? (
                    <span
                      className="constella-chat__fail-flag"
                      title="发送失败"
                      aria-label="发送失败"
                    >
                      <AlertCircle size={15} />
                    </span>
                  ) : null}
                  <div
                    className={
                      pulsingId === msg.id
                        ? "constella-chat__bubble constella-chat__pulse"
                        : "constella-chat__bubble"
                    }
                    data-status={msg.status ?? "sent"}
                  >
                    <div className="constella-chat__bubble-body">
                      {parts.map((p, i) =>
                        p.type === "mark" ? (
                          <mark
                            key={i}
                            className="constella-chat__highlight"
                          >
                            {p.value}
                          </mark>
                        ) : (
                          <React.Fragment key={i}>{p.value}</React.Fragment>
                        ),
                      )}
                    </div>
                    <div className="constella-chat__bubble-meta">
                      {isFailed ? (
                        <span className="constella-chat__status-failed">
                          <AlertCircle size={11} aria-hidden="true" />
                          发送失败
                        </span>
                      ) : isSending ? (
                        <span className="constella-chat__status-sending">
                          <Clock size={11} aria-hidden="true" />
                          发送中…
                        </span>
                      ) : null}
                      <span className="constella-chat__bubble-time">
                        {formatClock(msg.sentAt)}
                      </span>
                    </div>
                  </div>
                  {!mine && isFailed ? (
                    <span
                      className="constella-chat__fail-flag"
                      title="发送失败"
                      aria-label="发送失败"
                    >
                      <AlertCircle size={15} />
                    </span>
                  ) : null}
                </div>
              );

              return (
                <React.Fragment key={msg.id}>
                  {day}
                  <div
                    className="constella-chat__row"
                    data-mine={mine ? "true" : "false"}
                    data-has-avatar={
                      mine && customUserAvatar ? "true" : undefined
                    }
                    data-cluster={isFirstInRun ? "start" : "continued"}
                    data-pos={position}
                    data-message-id={msg.id}
                  >
                    {mine ? (
                      customUserAvatar ? (
                        <>
                          <div className="constella-chat__row-content constella-chat__row-content--mine">
                            {targetNames && isFirstInRun ? (
                              <div className="constella-chat__sender-line constella-chat__sender-line--mine">
                                <span className="constella-chat__recipient-tag">
                                  {isToAllAgents
                                    ? "发给全体"
                                    : `发给 ${targetNames}`}
                                </span>
                              </div>
                            ) : null}
                            {bubbleRow}
                          </div>
                          {isFirstInRun ? (
                            <span className="constella-chat__msg-avatar constella-chat__msg-avatar--mine">
                              <img
                                src={customUserAvatar}
                                alt={senderName}
                                className="constella-chat__msg-avatar-img"
                                onError={() => setAvatarFailed(true)}
                              />
                            </span>
                          ) : (
                            <span
                              className="constella-chat__msg-avatar constella-chat__msg-avatar--spacer"
                              aria-hidden="true"
                            />
                          )}
                        </>
                      ) : (
                        <>
                          {targetNames && isFirstInRun ? (
                            <div className="constella-chat__sender-line constella-chat__sender-line--mine">
                              <span className="constella-chat__recipient-tag">
                                {isToAllAgents
                                  ? "发给全体"
                                  : `发给 ${targetNames}`}
                              </span>
                            </div>
                          ) : null}
                          {bubbleRow}
                        </>
                      )
                    ) : (
                      <>
                        {showSender ? (
                          <span
                            className="constella-chat__msg-avatar"
                            data-fallback={
                              botKind === "other" ? "true" : "false"
                            }
                            aria-hidden="true"
                          >
                            <MemberBot
                              member={{
                                memberId: msg.from,
                                name: senderName,
                                kind: botKind,
                                status: "idle",
                              }}
                              still
                              light={light}
                              size={26}
                            />
                          </span>
                        ) : (
                          <span
                            className="constella-chat__msg-avatar constella-chat__msg-avatar--spacer"
                            aria-hidden="true"
                          />
                        )}
                        <div className="constella-chat__row-content">
                          {showSender ? (
                            <div className="constella-chat__sender-line">
                              <span
                                className={`constella-chat__sender ${kindColorClass(senderKind)}`}
                              >
                                {senderName}
                              </span>
                              {targetNames ? (
                                <span className="constella-chat__recipient-tag">
                                  → {isAgentToAll ? "全体" : targetNames}
                                </span>
                              ) : null}
                            </div>
                          ) : null}
                          {bubbleRow}
                        </div>
                      </>
                    )}
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

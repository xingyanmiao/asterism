import { AlertCircle, Clock, Smartphone } from "lucide-react";
import * as React from "react";
import { MemberBot } from "../constella/MemberBot";
import { formatClock, highlightText } from "./format";
import {
  inferBotKind,
  isOwnMember,
  kindColorClass,
  memberById,
  memberDisplayName,
} from "./members";
import { parseAttachments } from "./attachments";
import { MessageAttachment } from "./MessageAttachment";
import type { Member, Message } from "./types";

export function MessageRow({
  msg,
  members,
  groupId,
  allAgentIds,
  light,
  searchQuery,
  pulsingId,
  customUserAvatar,
  onAvatarError,
  isFirstInRun,
  position,
}: {
  msg: Message;
  members: readonly Member[];
  groupId: string | null;
  allAgentIds: string[];
  light: boolean;
  searchQuery: string;
  pulsingId: string | null;
  customUserAvatar: string | null;
  onAvatarError: () => void;
  isFirstInRun: boolean;
  position: string;
}) {
  const mine = isOwnMember(members, msg.from);
  const member = memberById(members, msg.from);
  const parts = groupId ? parseAttachments(msg.body) : [{ text: msg.body }];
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
      ? msg.to.map((id) => memberDisplayName(members, id)).join("、")
      : null;
  const isFailed = msg.status === "failed";
  const isSending = msg.status === "sending";
  const botKind = mine ? "other" : inferBotKind(msg.from, member);
  const senderKind =
    member?.kind && member.kind !== "other" ? member.kind : botKind;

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
        {parts.map((part, index) =>
          "path" in part && groupId ? (
            <MessageAttachment
              key={`${index}:${groupId}:${part.path}`}
              group={groupId}
              path={part.path}
              original={part.original}
            />
          ) : "text" in part && part.text ? (
            <div className="constella-chat__bubble-body" key={index}>
              {highlightText(part.text, searchQuery).map((piece, i) =>
                piece.type === "mark" ? (
                  <mark key={i} className="constella-chat__highlight">
                    {piece.value}
                  </mark>
                ) : (
                  <React.Fragment key={i}>{piece.value}</React.Fragment>
                ),
              )}
            </div>
          ) : null,
        )}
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
          {mine && msg.via === "phone" ? (
            <span className="constella-chat__via-phone">
              <Smartphone size={11} aria-hidden="true" />
              <span>来自手机</span>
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
    <div
      className="constella-chat__row"
      data-mine={mine ? "true" : "false"}
      data-has-avatar={mine && customUserAvatar ? "true" : undefined}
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
                    {isToAllAgents ? "发给全体" : `发给 ${targetNames}`}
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
                  onError={onAvatarError}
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
                  {isToAllAgents ? "发给全体" : `发给 ${targetNames}`}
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
              data-fallback={botKind === "other" ? "true" : "false"}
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
  );
}

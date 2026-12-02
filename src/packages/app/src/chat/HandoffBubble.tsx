import { MemberBot } from "../constella/MemberBot";
import { highlightText } from "./format";
import type { Member, Message } from "./types";

export function HandoffBubble({
  message,
  member,
  line,
  searchQuery,
}: {
  message: Message;
  member?: Member;
  line: string;
  searchQuery: string;
}) {
  const name = member?.name ?? message.from;
  return (
    <div className="constella-chat__handoff" data-message-id={message.id}>
      <span className="constella-chat__handoff-avatar" aria-label={name}>
        <MemberBot
          member={{
            memberId: message.from,
            name,
            kind: !member || member.kind === "human" ? "other" : member.kind,
            status: "idle",
          }}
          enabled={false}
          light={false}
        />
      </span>
      <span>
        {highlightText(line, searchQuery).map((part, index) =>
          part.type === "mark" ? (
            <mark className="constella-chat__highlight" key={index}>
              {part.value}
            </mark>
          ) : (
            part.value
          ),
        )}
      </span>
    </div>
  );
}

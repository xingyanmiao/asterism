import { MemberBot } from "../constella/MemberBot";
import { highlightText } from "./format";
import { displayNameForId } from "./members";
import type { Member, Message } from "./types";

export function HandoffBubble({
  message,
  member,
  line,
  searchQuery,
  light = false,
}: {
  message: Message;
  member?: Member;
  line: string;
  searchQuery: string;
  light?: boolean;
}) {
  const name = displayNameForId(message.from, member?.name);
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
          light={light}
          size={18}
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

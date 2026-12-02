import { MemberBot } from "../constella/MemberBot";
import { highlightText } from "./format";
import { displayNameForId, inferBotKind } from "./members";
import type { Member, Message } from "./types";

export function HandoffBubble({
  message,
  member,
  line,
  searchQuery,
  light = false,
  isFirstInRun = true,
}: {
  message: Message;
  member?: Member;
  line: string;
  searchQuery: string;
  light?: boolean;
  isFirstInRun?: boolean;
}) {
  const name = displayNameForId(message.from, member?.name);
  const kind = inferBotKind(message.from, member);
  return (
    <div
      className="constella-chat__handoff-row"
      data-cluster={isFirstInRun ? "start" : "continued"}
      data-message-id={message.id}
    >
      {isFirstInRun ? (
        <span
          className="constella-chat__handoff-avatar"
          data-fallback={kind === "other" ? "true" : "false"}
          aria-label={name}
        >
          <MemberBot
            member={{
              memberId: message.from,
              name,
              kind,
              status: "idle",
            }}
            still
            light={light}
            size={18}
          />
        </span>
      ) : (
        <span
          className="constella-chat__handoff-avatar constella-chat__handoff-avatar--spacer"
          aria-hidden="true"
        />
      )}
      <div className="constella-chat__handoff">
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
    </div>
  );
}

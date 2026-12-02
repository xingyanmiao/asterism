import { kindAccentVar, memberDisplayName } from "./members";
import type { Member } from "./types";

export function RecipientMentions({
  members,
  choices,
  active,
  onChoose,
}: {
  members: readonly Member[];
  choices: readonly Member[];
  active?: Member;
  onChoose: (id: string) => void;
}) {
  return (
    <ul
      className="constella-chat__mentions"
      id="constella-mention-options"
      role="listbox"
      aria-label="选择收件人"
    >
      {choices.map((member) => (
        <li
          key={member.id}
          id={`constella-mention-${member.id}`}
          role="option"
          aria-selected={member === active}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onChoose(member.id)}
        >
          <span
            className="constella-chat__to-dot"
            style={{ background: kindAccentVar(member.kind) }}
            aria-hidden="true"
          />
          <span>{memberDisplayName(members, member.id)}</span>
        </li>
      ))}
    </ul>
  );
}

export function RecipientChips({
  members,
  selected,
  recipients,
  editable,
  remove,
}: {
  members: readonly Member[];
  selected: readonly string[];
  recipients: readonly Member[];
  editable: boolean;
  remove: (id: string) => void;
}) {
  return (
    <div
      className="constella-chat__recipient-chips"
      role="group"
      aria-label="收件人"
    >
      {selected.map((id) => {
        const exists = recipients.some((member) => member.id === id);
        const displayName = memberDisplayName(members, id);
        const name = exists ? displayName : `${displayName}（已离群）`;
        return (
          <button
            key={id}
            type="button"
            disabled={!editable}
            aria-label={`移除收件人 ${name}`}
            onClick={() => remove(id)}
          >
            → {name} ×
          </button>
        );
      })}
    </div>
  );
}

import { displayNameForId } from "./members.ts";
import type { Member } from "./types";

export const RECIPIENT_DRAG_TYPE = "application/x-constella-recipient";

export function recipientMembers(members: readonly Member[]) {
  return members.filter((member) => !member.isMe && member.id !== "xingyan");
}

export function selectRecipient(
  selected: string[],
  members: readonly Member[],
  id: string,
) {
  return !selected.includes(id) &&
    recipientMembers(members).some((member) => member.id === id)
    ? [...selected, id]
    : selected;
}

export function mentionAt(body: string, cursor: number) {
  const match = /@([^\s@]*)$/u.exec(body.slice(0, cursor));
  return match
    ? { start: cursor - match[1].length - 1, end: cursor, query: match[1] }
    : null;
}

export function recipientRequest(selected: string[]) {
  return { recipients: selected };
}

export function mentionChoices(
  members: readonly Member[],
  selected: string[],
  query: string,
) {
  const search = query.toLowerCase();
  return recipientMembers(members).filter(
    (member) =>
      !selected.includes(member.id) &&
      [displayNameForId(member.id, member.name), member.name, member.id].some(
        (name) => name.toLowerCase().includes(search),
      ),
  );
}

export function droppedRecipient(
  transfer: Pick<DataTransfer, "getData">,
  draggedId: string,
) {
  return transfer.getData(RECIPIENT_DRAG_TYPE) === draggedId
    ? draggedId
    : undefined;
}

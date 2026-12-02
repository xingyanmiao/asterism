import { createContext, useContext } from "react";

export interface GroupInfoDrawerContextValue {
  readonly narrow: boolean;
  readonly light: boolean;
  readonly registerClose: (close: (() => void) | null) => void;
}

const DEFAULT_CONTEXT: GroupInfoDrawerContextValue = {
  narrow: false,
  light: true,
  registerClose: () => {},
};

export const GroupInfoDrawerContext =
  createContext<GroupInfoDrawerContextValue>(DEFAULT_CONTEXT);

export function useGroupInfoDrawerContext(): GroupInfoDrawerContextValue {
  return useContext(GroupInfoDrawerContext);
}

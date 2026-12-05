import {
  modelThinkingSettings,
  resolveThinkingEffort,
} from "../constella/extensions/helpers.ts";
import type { Group, Member } from "./types.ts";
import type {
  AgentOverrideFields,
  AgentProfile,
  ThinkingEffort,
} from "../constella/extensions/types.ts";
import type { MemoryNote } from "../profile/api.ts";

export interface LimitValues {
  daily: number;
  hourly: number;
}

export interface LimitOverride {
  daily?: number;
  hourly?: number;
}

export interface MemberOverrideStatus {
  readonly modelInherited: boolean;
  readonly thinkingInherited: boolean;
  readonly fastInherited: boolean;
  readonly supportsFast: boolean;
  readonly effectiveFast: boolean;
  readonly thinkingCapability: AgentProfile["thinkingCapability"];
  readonly limitsInherited: boolean;
  readonly dailyInherited: boolean;
  readonly hourlyInherited: boolean;
  readonly roleInherited: boolean;
  /** True when model, thinking effort, Fast, and per-group limits all inherit global defaults. */
  readonly isInherited: boolean;
  /** Count of overridden dimensions among model, thinking effort, Fast, and limits (0..4). */
  readonly overrideCount: number;
  readonly effectiveModel: string;
  readonly effectiveThinking: ThinkingEffort | null;
  readonly effectiveLimits: LimitValues | null;
}

export type GroupMemorySource =
  | {
      readonly kind: "none";
      readonly groupId: null;
      readonly canLoad: false;
      readonly canEdit: false;
      readonly reason: string;
    }
  | {
      readonly kind: "unavailable";
      readonly groupId: string;
      readonly groupName: string;
      readonly canLoad: false;
      readonly canEdit: false;
      readonly reason: string;
    }
  | {
      readonly kind: "unmanaged";
      readonly groupId: string;
      readonly groupName: string;
      readonly canLoad: false;
      readonly canEdit: false;
      readonly reason: string;
    }
  | {
      readonly kind: "ready";
      readonly groupId: string;
      readonly groupName: string;
      readonly archived: boolean;
      readonly canLoad: true;
      readonly canEdit: true;
    };

export function isModelInherited(overrides?: AgentOverrideFields): boolean {
  return (
    typeof overrides?.model !== "string" || overrides.model.trim().length === 0
  );
}

export function isThinkingInherited(
  overrides?: AgentOverrideFields,
  supportsThinking = true,
): boolean {
  if (!supportsThinking) return true;
  return overrides?.thinkingEffort === undefined;
}

export function isRoleInherited(overrides?: AgentOverrideFields): boolean {
  return overrides?.roleDescription === undefined;
}

export function isLimitsInherited(limitOverride?: LimitOverride): boolean {
  return (
    limitOverride?.daily === undefined && limitOverride?.hourly === undefined
  );
}

export function resolveMemberOverrideStatus(params: {
  agent: AgentProfile;
  overrides?: AgentOverrideFields;
  globalLimits?: LimitValues;
  limitOverride?: LimitOverride;
}): MemberOverrideStatus {
  const { agent, overrides, globalLimits, limitOverride } = params;
  const modelInherited = isModelInherited(overrides);
  const effectiveModel = modelInherited
    ? agent.model
    : (overrides?.model ?? agent.model);
  const { thinkingCapability, supportsFast } = modelThinkingSettings(
    agent,
    effectiveModel,
  );
  const fastInherited =
    agent.source.kind !== "local" ||
    agent.source.tool !== "codex" ||
    overrides?.fast === undefined;
  const effectiveFast =
    supportsFast && (overrides?.fast ?? agent.fast ?? false);
  const thinkingInherited = isThinkingInherited(
    overrides,
    agent.thinkingCapability.supported,
  );
  const dailyInherited = limitOverride?.daily === undefined;
  const hourlyInherited = limitOverride?.hourly === undefined;
  const limitsInherited = dailyInherited && hourlyInherited;
  const roleInherited = isRoleInherited(overrides);

  const overrideCount =
    Number(!modelInherited) +
    Number(!thinkingInherited) +
    Number(!fastInherited) +
    Number(!limitsInherited);

  const effectiveThinking = resolveThinkingEffort(
    overrides?.thinkingEffort ?? agent.thinkingEffort,
    thinkingCapability,
  );
  const effectiveLimits = globalLimits
    ? {
        daily: limitOverride?.daily ?? globalLimits.daily,
        hourly: limitOverride?.hourly ?? globalLimits.hourly,
      }
    : limitOverride?.daily !== undefined && limitOverride?.hourly !== undefined
      ? { daily: limitOverride.daily, hourly: limitOverride.hourly }
      : null;

  return {
    modelInherited,
    thinkingInherited,
    fastInherited,
    supportsFast,
    effectiveFast,
    thinkingCapability,
    limitsInherited,
    dailyInherited,
    hourlyInherited,
    roleInherited,
    isInherited: overrideCount === 0,
    overrideCount,
    effectiveModel,
    effectiveThinking,
    effectiveLimits,
  };
}

export function clearOverrideFields(
  overrides: AgentOverrideFields | undefined,
  fields: readonly (keyof AgentOverrideFields)[],
): AgentOverrideFields {
  if (!overrides) return {};
  const next = { ...overrides };
  for (const field of fields) delete next[field];
  return next;
}

export function patchGroupLimitOverrides<K extends string>(
  groups: Readonly<Record<string, Partial<Record<K, LimitOverride>>>>,
  groupId: string,
  agentId: K,
  nextLimit: LimitOverride | null,
): Record<string, Partial<Record<K, LimitOverride>>> {
  const nextGroups: Record<string, Partial<Record<K, LimitOverride>>> = {};
  for (const key of Object.keys(groups)) {
    const entry = groups[key];
    if (!entry) continue;
    Object.defineProperty(nextGroups, key, {
      value: { ...entry },
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  const currentGroup: Partial<Record<K, LimitOverride>> = Object.hasOwn(
    nextGroups,
    groupId,
  )
    ? { ...nextGroups[groupId] }
    : {};

  const cleaned: LimitOverride = {};
  if (nextLimit?.daily !== undefined) cleaned.daily = nextLimit.daily;
  if (nextLimit?.hourly !== undefined) cleaned.hourly = nextLimit.hourly;

  if (cleaned.daily !== undefined || cleaned.hourly !== undefined) {
    currentGroup[agentId] = cleaned;
  } else {
    delete currentGroup[agentId];
  }

  if (Object.keys(currentGroup).length > 0) {
    Object.defineProperty(nextGroups, groupId, {
      value: currentGroup,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  } else {
    delete nextGroups[groupId];
  }
  return nextGroups;
}

export function filterGroupMemberAgents(
  groupMembers: readonly Member[],
  installedAgents: readonly AgentProfile[],
): AgentProfile[] {
  const byId = new Map(installedAgents.map((agent) => [agent.id, agent]));
  const result: AgentProfile[] = [];
  const seen = new Set<string>();
  for (const member of groupMembers) {
    if (member.isMe || member.id === "xingyan") continue;
    if (seen.has(member.id)) continue;
    const agent = byId.get(member.id);
    if (agent) {
      seen.add(member.id);
      result.push(agent);
    }
  }
  return result;
}

export function availableAgentsToAdd<T extends { readonly id: string }>(
  groupMembers: readonly Member[],
  installedAgents: readonly T[],
): T[] {
  const memberIds = new Set(groupMembers.map((member) => member.id));
  return installedAgents.filter((agent) => !memberIds.has(agent.id));
}

export function resolveGroupMemorySource(
  group: Pick<Group, "id" | "name" | "managed" | "archived"> | null | undefined,
  options: { readonly inTauri?: boolean } = {},
): GroupMemorySource {
  const inTauri = options.inTauri ?? true;
  if (!group || !group.id) {
    return {
      kind: "none",
      groupId: null,
      canLoad: false,
      canEdit: false,
      reason: "当前未选择群聊。",
    };
  }
  if (!inTauri) {
    return {
      kind: "unavailable",
      groupId: group.id,
      groupName: group.name,
      canLoad: false,
      canEdit: false,
      reason: "当前不在星汇桌面环境中，无法读取群聊记忆。",
    };
  }
  if (group.managed === false) {
    return {
      kind: "unmanaged",
      groupId: group.id,
      groupName: group.name,
      canLoad: false,
      canEdit: false,
      reason: "这个旧群还没有群文件夹，暂不支持群记忆。",
    };
  }
  return {
    kind: "ready",
    groupId: group.id,
    groupName: group.name,
    archived: Boolean(group.archived),
    canLoad: true,
    canEdit: true,
  };
}

export function orderGroupMemoryNotes(
  notes: readonly MemoryNote[],
): MemoryNote[] {
  return [...notes].reverse();
}

export function formatGroupNoteTime(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const startOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round(
    (startOfDay(now) - startOfDay(date)) / 86_400_000,
  );
  const time = date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  if (diffDays === 0) return `今天 ${time}`;
  if (diffDays === 1) return `昨天 ${time}`;
  if (date.getFullYear() === now.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日 ${time}`;
  }
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${time}`;
}

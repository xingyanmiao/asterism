import { STANDARD_THINKING_LEVELS } from "./extensions/helpers.ts";
import { displayNameForId } from "../chat/members.ts";
import type {
  AgentOverrideFields,
  AgentProfile,
  GroupOverride,
  LocalToolKind,
  SupervisorConfig,
} from "./extensions/types";

export {
  COMPANY_ORDER,
  EFFORT_ORDER,
  groupModels,
  inferModelCompany,
} from "./extensions/model-grouping.ts";
export type {
  ModelCompany,
  ModelCompanyGroup,
  ModelEffort,
  ModelEntry,
  ModelVariant,
} from "./extensions/model-grouping.ts";
export {
  EFFORT_LABELS,
  findBestVariant,
  findModelSelection,
  formatEffortLabel,
  formatVariantBadges,
  searchGroupedModels,
} from "./extensions/model-query.ts";
export type {
  ModelSearchMatch,
  ModelSelection,
} from "./extensions/model-query.ts";

type AgentDefaults = Partial<Record<LocalToolKind, AgentOverrideFields>>;

export interface AgentSettingsDocument {
  version: 1;
  supervisor: SupervisorConfig;
  global: AgentDefaults;
  groups: Record<string, AgentDefaults>;
}

export interface Discovery {
  defaultSupervisor: "Claude" | "Codex";
  agents: {
    id: LocalToolKind;
    name: string;
    path: string | null;
    version: string | null;
  }[];
}

export function formatModelOption(model: {
  id: string;
  label: string;
}): string {
  return model.label === model.id ? model.id : `${model.label} · ${model.id}`;
}

export function resolveAgentFields(
  automatic: AgentOverrideFields,
  global?: AgentOverrideFields,
  group?: AgentOverrideFields,
): AgentOverrideFields {
  return { ...automatic, ...global, ...group };
}

export function setGroupOverride(
  groups: AgentSettingsDocument["groups"],
  groupId: string,
  agentId: LocalToolKind,
  fields: AgentOverrideFields,
): AgentSettingsDocument["groups"] {
  const group = { ...(Object.hasOwn(groups, groupId) ? groups[groupId] : {}) };
  if (Object.keys(fields).length > 0) group[agentId] = fields;
  else delete group[agentId];
  const next = { ...groups, [groupId]: group };
  if (Object.keys(group).length === 0) delete next[groupId];
  return next;
}

export function toGroupOverrides(
  groups: AgentSettingsDocument["groups"],
): GroupOverride[] {
  return Object.entries(groups).flatMap(([groupId, agents]) =>
    Object.entries(agents).map(([agentId, overrides]) => ({
      groupId,
      agentId,
      overrides,
    })),
  );
}

export function agentProfiles(
  discovery: Discovery,
  global: AgentDefaults,
): AgentProfile[] {
  return discovery.agents.map(({ id, name, path, version }) => {
    const supportsThinking = id === "claude-code" || id === "codex";
    const fields = resolveAgentFields(
      {
        model: "",
        roleDescription: "",
        ...(id === "codex" ? { fast: false } : {}),
        ...(supportsThinking ? { thinkingEffort: "medium" } : {}),
      },
      global[id],
    );
    return {
      id,
      name: displayNameForId(id, name),
      source: {
        kind: "local",
        tool: id,
        ...(path ? { binaryPath: path } : {}),
        ...(version ? { version } : {}),
      },
      status: path ? "installed" : "not-installed",
      model: fields.model ?? "",
      availableModels: [],
      roleDescription: fields.roleDescription ?? "",
      thinkingEffort: supportsThinking ? (fields.thinkingEffort ?? null) : null,
      fast: id === "codex" ? fields.fast : undefined,
      thinkingCapability: {
        supported: supportsThinking,
        supportedLevels: supportsThinking
          ? STANDARD_THINKING_LEVELS
          : undefined,
      },
    };
  });
}

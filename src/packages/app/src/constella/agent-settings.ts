import { displayNameForId } from "../chat/members.ts";
import type {
  AgentOverrideFields,
  AgentProfile,
  GroupOverride,
  LocalToolKind,
  SupervisorConfig,
} from "./extensions/types";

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

const modelCandidates: Record<LocalToolKind, readonly string[]> = {
  "claude-code": ["sonnet", "opus", "haiku"],
  codex: ["gpt-5.2-codex", "gpt-5.2", "gpt-5.1-codex-mini"],
  cursor: ["auto", "sonnet-4.6", "gpt-5.2"],
  antigravity: ["gemini-3-pro", "gemini-3-flash", "claude-sonnet-4-6"],
  opencode: [
    "opencode/big-pickle",
    "anthropic/claude-sonnet-4-6",
    "openai/gpt-5.2",
  ],
};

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
      availableModels: modelCandidates[id].map((model) => ({
        id: model,
        label: model,
      })),
      roleDescription: fields.roleDescription ?? "",
      thinkingEffort: supportsThinking ? (fields.thinkingEffort ?? null) : null,
      thinkingCapability: { supported: supportsThinking },
    };
  });
}

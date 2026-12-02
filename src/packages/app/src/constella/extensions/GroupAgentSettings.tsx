import { resolveAgentFields } from "../agent-settings";
import { AgentModelSettings } from "./AgentModelSettings";
import { AgentRoleSettings } from "./AgentRoleSettings";
import { countOverriddenFields, findGroupOverride } from "./helpers";
import type {
  AgentOverrideFields,
  AgentProfile,
  ExtensionGroupRef,
  ExtensionsCallbacks,
  GroupOverride,
} from "./types";

export function GroupAgentSettings({
  agent,
  group,
  groupOverrides,
  callbacks,
}: {
  agent: AgentProfile;
  group: ExtensionGroupRef;
  groupOverrides: readonly GroupOverride[];
  callbacks: ExtensionsCallbacks;
}) {
  const overrides = findGroupOverride(groupOverrides, group.id, agent.id);
  const effective = resolveAgentFields(
    { model: agent.model, roleDescription: agent.roleDescription },
    agent.thinkingEffort ? { thinkingEffort: agent.thinkingEffort } : undefined,
    overrides,
  );
  const save = (fields: AgentOverrideFields) =>
    callbacks.onUpdateGroupOverride(group.id, agent.id, fields);
  const resetField = (field: keyof AgentOverrideFields) => {
    const { [field]: _, ...remaining } = overrides ?? {};
    save(remaining);
  };

  return (
    <section aria-label={`${agent.name} 本群覆盖`}>
      {countOverriddenFields(overrides) > 0 && (
        <button
          type="button"
          className="constella-ext__link-btn"
          onClick={() => callbacks.onResetGroupOverride(group.id, agent.id)}
        >
          全部恢复默认
        </button>
      )}
      <AgentModelSettings
        agent={agent}
        effective={effective}
        overrides={overrides}
        groupName={group.name}
        handleModelChange={(model) => {
          if (model) save({ ...overrides, model });
        }}
        handleResetModel={() => resetField("model")}
        handleThinkingChange={(thinkingEffort) =>
          save({ ...overrides, thinkingEffort })
        }
        handleResetThinking={() => resetField("thinkingEffort")}
      />
      <AgentRoleSettings
        value={effective.roleDescription ?? ""}
        isGroupScope
        roleOverridden={overrides?.roleDescription !== undefined}
        onChange={(roleDescription) => save({ ...overrides, roleDescription })}
        onReset={() => resetField("roleDescription")}
      />
    </section>
  );
}

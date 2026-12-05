import { AgentModelSettings } from "./AgentModelSettings";
import { AgentRoleSettings } from "./AgentRoleSettings";
import type { useAgentModels } from "./use-agent-models";
import type { AgentProfile, ExtensionsCallbacks } from "./types";

export function AgentSettings({
  agent,
  modelQuery,
  onUpdateGlobal,
}: {
  agent: AgentProfile;
  modelQuery: ReturnType<typeof useAgentModels>;
  onUpdateGlobal: ExtensionsCallbacks["onUpdateAgentGlobal"];
}) {
  return (
    <>
      <AgentModelSettings
        agent={agent}
        modelQuery={modelQuery}
        handleFastChange={(fast) => onUpdateGlobal(agent.id, { fast })}
        effective={{
          model: agent.model,
          fast: agent.fast,
          ...(agent.thinkingEffort && { thinkingEffort: agent.thinkingEffort }),
        }}
        handleModelChange={(model) => onUpdateGlobal(agent.id, { model })}
        handleResetModel={() => onUpdateGlobal(agent.id, { model: "" })}
        handleThinkingChange={(thinkingEffort) =>
          onUpdateGlobal(agent.id, { thinkingEffort })
        }
        handleResetThinking={() =>
          onUpdateGlobal(agent.id, { thinkingEffort: null })
        }
      />
      <AgentRoleSettings
        value={agent.roleDescription}
        isGroupScope={false}
        roleOverridden={false}
        onChange={(roleDescription) =>
          onUpdateGlobal(agent.id, { roleDescription })
        }
        onReset={() => {}}
      />
    </>
  );
}

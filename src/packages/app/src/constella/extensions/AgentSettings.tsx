import { AgentModelSettings } from "./AgentModelSettings";
import { AgentRoleSettings } from "./AgentRoleSettings";
import type { AgentProfile, ExtensionsCallbacks } from "./types";

export function AgentSettings({
  agent,
  onUpdateGlobal,
}: {
  agent: AgentProfile;
  onUpdateGlobal: ExtensionsCallbacks["onUpdateAgentGlobal"];
}) {
  return (
    <>
      <AgentModelSettings
        agent={agent}
        effective={{
          model: agent.model,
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

import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentProfile, ModelOption } from "./types";

export function useAgentModels(
  agent: AgentProfile | undefined,
  enabled: boolean,
) {
  const localTool =
    enabled && agent?.source.kind === "local" ? agent.source.tool : null;
  const [modelQuery, setModelQuery] = useState<{
    tool: NonNullable<typeof localTool>;
    models?: ModelOption[];
    error?: string;
  }>();
  const requestId = useRef(0);
  const loadModels = useCallback(
    (refresh: boolean) => {
      if (!localTool) return;
      const id = ++requestId.current;
      setModelQuery({ tool: localTool });
      void invoke<ModelOption[]>("constella_agent_models", {
        agent: localTool,
        refresh,
      }).then(
        (models) => {
          if (id === requestId.current)
            setModelQuery({ tool: localTool, models });
        },
        (error: unknown) => {
          if (id === requestId.current) {
            setModelQuery({
              tool: localTool,
              error:
                typeof error === "string" ? error : "暂时无法读取可用模型。",
            });
          }
        },
      );
    },
    [localTool],
  );

  useEffect(() => {
    loadModels(false);
    return () => {
      requestId.current += 1;
    };
  }, [loadModels]);

  const currentQuery = modelQuery?.tool === localTool ? modelQuery : undefined;
  const loadingModels =
    localTool !== null && !currentQuery?.models && !currentQuery?.error;
  const modelOptions = localTool
    ? (currentQuery?.models ?? [])
    : (agent?.availableModels ?? []);

  return {
    localTool,
    modelOptions,
    loadingModels,
    error: currentQuery?.error,
    loadModels,
  };
}

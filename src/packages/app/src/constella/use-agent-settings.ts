import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  agentProfiles,
  setGroupOverride,
  toGroupOverrides,
} from "./agent-settings";
import type { AgentSettingsDocument, Discovery } from "./agent-settings";
import type { ExtensionsCallbacks, LocalToolKind } from "./extensions/types";

const command = "constella_agent_settings";

export function useAgentSettings(active: boolean) {
  const [document, setDocument] = useState<AgentSettingsDocument>();
  const latest = useRef<AgentSettingsDocument>(undefined);
  const queue = useRef(Promise.resolve());
  const [discovery, setDiscovery] = useState<Discovery>();
  const [settingsError, setSettingsError] = useState<string>();
  const [discoveryError, setDiscoveryError] = useState<string>();
  const detectionRevision = useRef(0);
  const [saveError, setSaveError] = useState<string>();

  const loadSettings = useCallback(async () => {
    try {
      const loaded = await invoke<AgentSettingsDocument>(command);
      if (latest.current) return;
      latest.current = loaded;
      setDocument(loaded);
      setSettingsError(undefined);
    } catch (error) {
      if (!latest.current) setSettingsError(String(error));
    }
  }, []);

  const detect = useCallback(async () => {
    const revision = ++detectionRevision.current;
    try {
      const result = await invoke<Discovery>("constella_discover_agents");
      if (revision !== detectionRevision.current) return;
      setDiscovery(result);
      setDiscoveryError(undefined);
    } catch (error) {
      if (revision !== detectionRevision.current) return;
      setDiscovery(undefined);
      setDiscoveryError(String(error));
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    if (!latest.current) void loadSettings();
    void detect();
  }, [active, detect, loadSettings]);

  function save(next: AgentSettingsDocument) {
    latest.current = next;
    setDocument(next);
    setSaveError(undefined);
    queue.current = queue.current.then(async () => {
      try {
        await invoke(command, { settings: next });
      } catch (error) {
        if (latest.current === next) setSaveError(String(error));
      }
    });
  }

  function change(
    update: (current: AgentSettingsDocument) => AgentSettingsDocument,
  ) {
    if (latest.current) save(update(latest.current));
  }

  const callbacks: ExtensionsCallbacks = {
    onChangeSupervisor: (supervisor) =>
      change((current) => ({
        ...current,
        supervisor: supervisor.mode === "auto" ? { mode: "auto" } : supervisor,
      })),
    onUpdateAgentGlobal: (agentId, patch) =>
      change((current) => {
        const id = agentId as LocalToolKind;
        const { model, thinkingEffort, ...otherFields } = patch;
        const fields = { ...current.global[id], ...otherFields };
        if (model !== undefined) {
          if (model) fields.model = model;
          else delete fields.model;
        }
        if (thinkingEffort !== undefined) {
          if (thinkingEffort === null) delete fields.thinkingEffort;
          else fields.thinkingEffort = thinkingEffort;
        }
        const global = { ...current.global, [id]: fields };
        if (Object.keys(fields).length === 0) delete global[id];
        return { ...current, global };
      }),
    onUpdateGroupOverride: (groupId, agentId, fields) =>
      change((current) => ({
        ...current,
        groups: setGroupOverride(
          current.groups,
          groupId,
          agentId as LocalToolKind,
          fields,
        ),
      })),
    onResetGroupOverride: (groupId, agentId) =>
      callbacks.onUpdateGroupOverride(groupId, agentId, {}),
    onRefreshDiscovery: detect,
    onAddApiKey: () => {},
    onDeleteApiKey: () => {},
  };

  return {
    agents:
      discovery && document
        ? agentProfiles(discovery, document.global)
        : undefined,
    groupOverrides: document ? toGroupOverrides(document.groups) : [],
    supervisor:
      document?.supervisor.mode === "manual"
        ? document.supervisor
        : {
            mode: "auto" as const,
            resolvedAgentId:
              discovery?.defaultSupervisor === "Claude"
                ? "claude-code"
                : "codex",
          },
    callbacks,
    loadError: settingsError ?? discoveryError,
    retryLoad: () => {
      setSettingsError(undefined);
      setDiscoveryError(undefined);
      if (!latest.current) void loadSettings();
      void detect();
    },
    saveError,
    retrySave: () => {
      if (latest.current) save(latest.current);
    },
  };
}

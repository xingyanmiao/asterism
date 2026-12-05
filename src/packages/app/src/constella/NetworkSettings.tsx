import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@agent-hud/ui/components/button";
import { Input } from "@agent-hud/ui/components/input";
import { ToggleRow } from "../settings/SettingsControls";
import { Section } from "../settings/SettingsPrimitives";

type Preferences = { enabled: boolean; address: string };
type NetworkView = {
  settings: Preferences;
  source: "custom" | "system" | "environment" | "direct";
  addresses: string[];
};

const sourceLabels = {
  custom: "自定义代理",
  system: "跟随系统代理",
  environment: "跟随启动时的代理",
  direct: "直连",
};
const command = "constella_network_settings";

export function NetworkSettings() {
  const [view, setView] = useState<NetworkView>();
  const [draft, setDraft] = useState<Preferences>({
    enabled: false,
    address: "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void invoke<NetworkView>(command).then(
      (next) => {
        if (!active) return;
        setView(next);
        setDraft(next.settings);
      },
      () => {
        if (active) setError("无法读取网络设置。");
      },
    );
    return () => {
      active = false;
    };
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!view) return;
    setSaving(true);
    setError("");
    try {
      const settings = {
        enabled: draft.enabled,
        address: draft.enabled ? draft.address.trim() : view.settings.address,
      };
      const next = await invoke<NetworkView>(command, { settings });
      setDraft(next.settings);
      setView(next);
    } catch (failure) {
      setError(typeof failure === "string" ? failure : "无法保存网络设置。");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section title="网络" plain>
      <p role="status">
        {view
          ? sourceLabels[view.source] +
            (view.addresses.length ? `：${view.addresses.join("、")}` : "")
          : error
            ? "网络状态不可用"
            : "正在读取网络设置…"}
      </p>
      {view && (
        <form onSubmit={(event) => void save(event)}>
          <ToggleRow
            title="自定义代理"
            checked={draft.enabled}
            disabled={saving}
            change={(enabled) =>
              setDraft((current) => ({ ...current, enabled }))
            }
          />
          {draft.enabled && (
            <label>
              代理地址
              <Input
                type="text"
                placeholder="http://127.0.0.1:7897"
                value={draft.address}
                disabled={saving}
                required
                onChange={(event) => {
                  const address = event.currentTarget.value;
                  setDraft((current) => ({ ...current, address }));
                }}
              />
            </label>
          )}
          <Button
            size="sm"
            variant="outline"
            className="settings-button"
            type="submit"
            disabled={
              saving ||
              (draft.enabled === view.settings.enabled &&
                (!draft.enabled || draft.address === view.settings.address))
            }
          >
            {saving ? "正在保存…" : "保存"}
          </Button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      <p>Asterism 会和你的官方客户端走同一条网络，不提供绕过地区限制的功能。</p>
    </Section>
  );
}

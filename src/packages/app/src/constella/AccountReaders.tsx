import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";

export const readerNames = {
  cursor: "Cursor",
  grokBot: "Grok Bot",
  deepseek: "DeepSeek Harness",
  claude: "Claude 桌面 App",
} as const;

export type Reader = keyof typeof readerNames;
export type AccountReaderSettings = Record<Reader, boolean>;

export function useAccountReaders(onSaved: () => void) {
  const [settings, setSettings] = useState<AccountReaderSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    invoke<AccountReaderSettings>("constella_account_readers").then(
      (result) => {
        if (active) setSettings(result);
      },
      () => {
        if (active) setError("无法读取额度读取设置。");
      },
    );
    return () => {
      active = false;
    };
  }, []);

  async function update(reader: Reader, enabled: boolean) {
    if (!settings || saving) return;
    setSaving(true);
    setError("");
    try {
      setSettings(
        await invoke<AccountReaderSettings>("constella_account_readers", {
          settings: { ...settings, [reader]: enabled },
        }),
      );
      onSaved();
    } catch {
      setError("无法保存额度读取设置。");
    } finally {
      setSaving(false);
    }
  }

  return { settings, saving, error, update };
}

export function AccountReaderSwitch({
  reader,
  state,
}: {
  reader: Reader;
  state: ReturnType<typeof useAccountReaders>;
}) {
  return (
    <label className="constella-dispatch-live">
      <input
        type="checkbox"
        role="switch"
        checked={state.settings?.[reader] ?? false}
        disabled={!state.settings || state.saving}
        aria-label={`${readerNames[reader]} 额度读取`}
        aria-describedby={`account-reader-${reader}`}
        onChange={(event) =>
          void state.update(reader, event.currentTarget.checked)
        }
      />
      <span>额度读取</span>
      <small id={`account-reader-${reader}`}>
        使用 {readerNames[reader]} 的登录信息查询额度，凭据仅在本机使用。
      </small>
    </label>
  );
}

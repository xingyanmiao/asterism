import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";

const readers = {
  cursor: "Cursor",
  grokBot: "Grok Bot",
  deepseek: "DeepSeek Harness",
  claude: "Claude 桌面 App",
} as const;

type Reader = keyof typeof readers;
export type AccountReaderSettings = Record<Reader, boolean>;

export function AccountReaders() {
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
    } catch {
      setError("无法保存额度读取设置。");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="constella-dispatch-settings">
      <h2>额度读取</h2>
      <fieldset disabled={!settings || saving}>
        <p>
          默认不读取登录凭证；你在设置里开启某家的额度读取后，星汇只在本机用它查询额度，不保存、不外传。
        </p>
        {(Object.keys(readers) as Reader[]).map((reader) => (
          <div key={reader}>
            <label className="constella-dispatch-live">
              <input
                type="checkbox"
                role="switch"
                checked={settings?.[reader] ?? false}
                aria-describedby={`account-reader-${reader}`}
                onChange={(event) =>
                  void update(reader, event.currentTarget.checked)
                }
              />
              <span>{readers[reader]}</span>
              <small id={`account-reader-${reader}`}>
                开启后，星汇会在本机读取 {readers[reader]}{" "}
                的登录信息来查询额度，只在本机使用，不保存、不外传。
              </small>
            </label>
          </div>
        ))}
        {error && <p role="alert">{error}</p>}
      </fieldset>
    </section>
  );
}

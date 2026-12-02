import { useEffect, useId, useState, type FormEvent } from "react";
import { Button } from "@agent-hud/ui/components/button";
import { Input } from "@agent-hud/ui/components/input";
import { SmallButton } from "../../settings/SettingsControls";
import { Row, Section } from "../../settings/SettingsPrimitives";

export interface RemoteCredentialsSectionProps {
  hasCredentials: boolean;
  appId: string | null;
  busy: boolean;
  onSave: (appId: string, appSecret: string, onSaved: () => void) => void;
  onClear: (onCleared: () => void) => void;
}

export function RemoteCredentialsSection({
  hasCredentials,
  appId,
  busy,
  onSave,
  onClear,
}: RemoteCredentialsSectionProps) {
  const appIdFieldId = useId();
  const appSecretFieldId = useId();
  const [appIdInput, setAppIdInput] = useState("");
  const [appSecretInput, setAppSecretInput] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!hasCredentials) setConfirmClear(false);
  }, [hasCredentials]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedId = appIdInput.trim();
    const trimmedSecret = appSecretInput.trim();
    if (!trimmedId || !trimmedSecret) return;
    onSave(trimmedId, trimmedSecret, () => {
      setAppIdInput("");
      setAppSecretInput("");
    });
  }

  return (
    <Section title="凭据">
      {hasCredentials ? (
        <Row
          title={appId ? `已保存 · App ID ${appId}` : "已保存"}
          below={
            confirmClear ? (
              <div
                className="constella-remote__confirm"
                role="alertdialog"
                aria-label="确认清除凭据"
              >
                <span>
                  清除后需要重新填写 App ID 和 App Secret，确定清除吗？
                </span>
                <div className="constella-remote__confirm-actions">
                  <SmallButton
                    variant="outline"
                    disabled={busy}
                    onClick={() => setConfirmClear(false)}
                  >
                    取消
                  </SmallButton>
                  <SmallButton
                    variant="destructive"
                    disabled={busy}
                    onClick={() =>
                      onClear(() => {
                        setConfirmClear(false);
                        setAppSecretInput("");
                      })
                    }
                  >
                    确认清除
                  </SmallButton>
                </div>
              </div>
            ) : undefined
          }
        >
          {!confirmClear && (
            <SmallButton
              variant="outline"
              disabled={busy}
              onClick={() => setConfirmClear(true)}
            >
              清除
            </SmallButton>
          )}
        </Row>
      ) : (
        <form className="constella-remote__form" onSubmit={handleSubmit}>
          <div className="constella-remote__field">
            <label htmlFor={appIdFieldId}>App ID</label>
            <Input
              id={appIdFieldId}
              type="text"
              className="constella-remote__input"
              value={appIdInput}
              placeholder="cli_..."
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              onChange={(event) => setAppIdInput(event.target.value)}
            />
          </div>
          <div className="constella-remote__field">
            <label htmlFor={appSecretFieldId}>App Secret</label>
            <Input
              id={appSecretFieldId}
              type="password"
              className="constella-remote__input"
              value={appSecretInput}
              placeholder="输入 App Secret"
              autoComplete="new-password"
              disabled={busy}
              onChange={(event) => setAppSecretInput(event.target.value)}
            />
          </div>
          <div className="constella-remote__form-actions">
            <Button
              type="submit"
              size="sm"
              className="settings-button"
              disabled={busy || !appIdInput.trim() || !appSecretInput.trim()}
            >
              保存
            </Button>
          </div>
        </form>
      )}
    </Section>
  );
}

import { Button } from "@agent-hud/ui/components/button";
import { TooltipProvider } from "@agent-hud/ui/components/tooltip";
import {
  PanelServicesProvider,
  type PanelServices,
} from "@agent-hud/hud/PanelContext";
import { Toaster } from "sonner";
import { GuideLayer } from "../guide/GuideLayer";
import { openSettingsSteps } from "../guide/steps";
import type { NativeHUDMonitor } from "../lib/use-hud-geometry";
import { LoadingState } from "../LoadingState";
import { DisplayPane } from "../settings/DisplayPane";
import { GeneralPane } from "../settings/GeneralPane";
import { SmallButton, ToggleRow } from "../settings/SettingsControls";
import {
  Notice,
  Page,
  Section,
  type SettingsPaneProps,
} from "../settings/SettingsPrimitives";
import { ViewErrorBoundary } from "../ViewErrorBoundary";
import {
  DispatchSettings,
  type DispatchSettingsState,
} from "./DispatchSettings";

const groups = {
  general: "通用",
  display: "HUD 显示",
  dispatch: "派发与安全",
  privacy: "隐私",
} as const;

export type SettingsGroup = keyof typeof groups;
const groupIds = Object.keys(groups) as SettingsGroup[];
const guideSteps = openSettingsSteps.filter((step) => step.page === "display");

export function ConstellaSettings({
  group,
  onGroupChange,
  onOpenMembers,
  dispatch,
  theme,
  localOnly,
  settingsProps,
  panelServices,
  ready,
  selectedId,
  monitors,
  selectScreen,
  loading,
  error,
  refresh,
}: {
  group: SettingsGroup;
  onGroupChange: (group: SettingsGroup) => void;
  onOpenMembers: () => void;
  dispatch: DispatchSettingsState;
  theme: "light" | "dark";
  localOnly: boolean;
  settingsProps: SettingsPaneProps | null;
  panelServices: PanelServices;
  ready: boolean;
  selectedId: string;
  monitors: NativeHUDMonitor[];
  selectScreen: (id: string) => void;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<unknown>;
}) {
  const settings = dispatch.view?.settings;
  let content;
  switch (group) {
    case "general":
    case "display":
      content = (
        <>
          {error && <Notice tone="error">{error}</Notice>}
          {!settingsProps ? (
            <LoadingState
              label={loading ? "正在读取设置…" : "无法连接运行时"}
              failed={!loading}
              retryLabel="重试"
              onRetry={() => void refresh()}
            />
          ) : group === "general" ? (
            <GeneralPane {...settingsProps} localOnly={localOnly} />
          ) : ready && selectedId ? (
            <DisplayPane
              key={selectedId}
              {...settingsProps}
              monitors={monitors}
              selectedScreenId={selectedId}
              onSelectScreen={selectScreen}
            />
          ) : (
            <LoadingState label="正在读取显示器…" />
          )}
        </>
      );
      break;
    case "dispatch":
      content = <DispatchSettings dispatch={dispatch} />;
      break;
    case "privacy":
      content = (
        <Page>
          <Section title="附件">
            <ToggleRow
              title="允许 Claude 读取群附件"
              subtitle="真实派发时，Claude 可以读取当前群文件夹内的附件。"
              checked={settings?.claude_read_files ?? false}
              disabled={!settings || dispatch.busy}
              change={(enabled) => {
                if (settings)
                  void dispatch.update({
                    settings: { ...settings, claude_read_files: enabled },
                  });
              }}
            />
          </Section>
          <Section title="额度读取" plain>
            <p>
              默认关闭额度读取，开启后使用本机登录凭据查询额度，凭据仅在本机使用。
            </p>
            <SmallButton onClick={onOpenMembers}>在成员页管理</SmallButton>
          </Section>
          <Section title="凭据使用说明" plain>
            <p>API Key 接入的密钥由 macOS 钥匙串保管。API 调用费用由你承担。</p>
          </Section>
        </Page>
      );
      break;
  }

  return (
    <PanelServicesProvider value={panelServices}>
      <TooltipProvider delayDuration={400}>
        <div className="apple-app constella-settings-page" data-theme={theme}>
          <aside className="apple-sidebar">
            <nav aria-label="设置分组">
              {groupIds.map((id) => (
                <Button
                  key={id}
                  variant="ghost"
                  className={`apple-navigation${group === id ? " is-selected" : ""}`}
                  aria-current={group === id ? "page" : undefined}
                  onClick={() => onGroupChange(id)}
                >
                  {groups[id]}
                </Button>
              ))}
            </nav>
          </aside>
          <div className="apple-content">
            <header className="settings-header">
              <div className="settings-column">
                <h1>{groups[group]}</h1>
              </div>
            </header>
            <div className="settings-scroll" key={group}>
              <div className="settings-pane-content settings-column">
                <ViewErrorBoundary>{content}</ViewErrorBoundary>
              </div>
            </div>
          </div>
          {!localOnly && (
            <GuideLayer
              snapshot={settingsProps?.snapshot ?? null}
              settingsProps={settingsProps}
              version={null}
              steps={guideSteps}
              setPage={(page) => {
                if (page === "general" || page === "display")
                  onGroupChange(page);
              }}
            />
          )}
          <Toaster theme={theme} position="bottom-right" />
        </div>
      </TooltipProvider>
    </PanelServicesProvider>
  );
}

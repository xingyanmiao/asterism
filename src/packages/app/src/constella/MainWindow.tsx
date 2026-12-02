import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  useEffect,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { StatisticsWindow } from "../StatisticsWindow";
import { ChatWindow } from "../chat/ChatWindow";
import { PauseDispatch, useDispatchSettings } from "./DispatchSettings";
import { Extensions, GroupSettings, SaveError } from "./Extensions";
import { createDefaultRailItems, IconRail } from "./icons/IconRail";
import { useAgentSettings } from "./use-agent-settings";
import "./main-window.css";

const railItems = createDefaultRailItems();
type Page = "hud" | "chat" | "extensions";
type Destination = Page | "hud-settings";

export default function MainWindow({
  hudSettings,
  ...props
}: ComponentProps<typeof StatisticsWindow> & { hudSettings: ReactNode }) {
  const [page, setPage] = useState<Page | null>(() =>
    isTauri() ? null : "chat",
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const needsAgentSettings = page === "extensions" || page === "chat";
  const dispatch = useDispatchSettings();
  const agentSettings = useAgentSettings(needsAgentSettings);
  const selectPage = (id: Page) => {
    setSettingsOpen(false);
    setPage(id);
  };
  useEffect(() => {
    if (!isTauri()) return;
    let stopped = false;
    let revision = 0;
    const applyDestination = (destination: Destination) => {
      setPage(destination === "hud-settings" ? "hud" : destination);
      setSettingsOpen(destination === "hud-settings");
    };
    const subscription = getCurrentWebviewWindow().listen<Destination>(
      "constella:page",
      ({ payload }) => {
        if (stopped) return;
        revision += 1;
        applyDestination(payload);
      },
    );
    void subscription
      .then(async () => {
        if (stopped) return;
        const before = revision;
        const initial = await invoke<Destination>("constella_page");
        if (!stopped && before === revision) applyDestination(initial);
      })
      .catch(() => {
        if (!stopped) setPage((current) => current ?? "chat");
      });
    return () => {
      stopped = true;
      void subscription.then(
        (unlisten) => unlisten(),
        () => {},
      );
    };
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        !event.metaKey ||
        event.shiftKey ||
        event.altKey ||
        event.ctrlKey
      )
        return;
      switch (event.key) {
        case "1":
          selectPage("hud");
          break;
        case "2":
          selectPage("chat");
          break;
        case "3":
          selectPage("extensions");
          break;
        case ",":
          if (page) setSettingsOpen((open) => !open);
          break;
        default:
          return;
      }
      event.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [page]);

  return (
    <div className="constella-main constella-colors" data-theme={props.theme}>
      <IconRail
        items={railItems}
        activeId={settingsOpen ? "settings" : (page ?? "")}
        onSelect={(id) => {
          if (id === "settings" && page) setSettingsOpen((open) => !open);
          if (id === "hud" || id === "chat" || id === "extensions")
            selectPage(id);
        }}
      />
      <div className="constella-main-pages">
        <SaveError settings={agentSettings} />
        {(dispatch.error ?? dispatch.view?.notice) && (
          <div className="constella-settings-error" role="alert">
            {dispatch.error ?? dispatch.view?.notice}
            {dispatch.error && (
              <button
                type="button"
                onClick={() => void dispatch.update({})}
                disabled={dispatch.busy}
              >
                重试读取
              </button>
            )}
          </div>
        )}
        <section
          className="constella-main-page"
          hidden={page !== "hud" || settingsOpen}
          aria-label="HUD"
        >
          <StatisticsWindow
            {...props}
            windowActive={props.windowActive && page === "hud" && !settingsOpen}
          />
        </section>
        {page === "hud" && settingsOpen && (
          <section className="constella-main-page" aria-label="HUD 设置">
            {hudSettings}
          </section>
        )}
        <section
          className="constella-main-page"
          hidden={page !== "chat"}
          aria-label="群聊"
        >
          <ChatWindow
            light={props.theme === "light"}
            active={props.windowActive && page === "chat"}
            agents={agentSettings.agents?.filter(
              (agent) => agent.status === "installed",
            )}
            claudeActivity={dispatch.view?.activity}
            headerAction={<PauseDispatch dispatch={dispatch} compact />}
            onOpenSettings={() => setSettingsOpen(true)}
            renderSettings={
              page === "chat" && settingsOpen
                ? (group, mutate) =>
                    group ? (
                      <GroupSettings
                        key={group.id}
                        group={group}
                        mutate={mutate}
                        dispatch={dispatch}
                        settings={agentSettings}
                      />
                    ) : (
                      <p className="constella-settings-message">
                        暂无可设置的当前群。
                      </p>
                    )
                : undefined
            }
          />
        </section>
        {page === "extensions" && (
          <section
            className="constella-main-page"
            aria-label={settingsOpen ? "全局设置" : "拓展"}
          >
            <Extensions
              settings={agentSettings}
              dark={props.theme === "dark"}
              settingsView={settingsOpen}
              dispatch={dispatch}
            />
          </section>
        )}
      </div>
    </div>
  );
}

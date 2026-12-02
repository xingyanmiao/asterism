import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { StatisticsWindow } from "../StatisticsWindow";
import { ChatWindow } from "../chat/ChatWindow";
import type { Group } from "../chat/types";
import { ProfileProvider, useProfile } from "../profile/ProfileContext";
import { ProfilePage } from "../profile/ProfilePage";
import { UserAvatar } from "../profile/UserAvatar";
import { PauseDispatch, useDispatchSettings } from "./DispatchSettings";
import { Extensions, GroupSettings, SaveError } from "./Extensions";
import { createDefaultRailItems, IconRail } from "./icons/IconRail";
import { useAgentSettings } from "./use-agent-settings";
import "./main-window.css";

type Page = "hud" | "chat" | "extensions" | "profile";
type ContentPage = Exclude<Page, "profile">;
type Destination = Page | "hud-settings";

type MainWindowProps = ComponentProps<typeof StatisticsWindow> & {
  hudSettings: ReactNode;
};

export default function MainWindow(props: MainWindowProps) {
  return (
    <ProfileProvider>
      <MainWindowContent {...props} />
    </ProfileProvider>
  );
}

function MainWindowContent({ hudSettings, ...props }: MainWindowProps) {
  const { profile } = useProfile();
  const [page, setPage] = useState<Page | null>(() =>
    isTauri() ? null : "chat",
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const lastContentPage = useRef<ContentPage>("chat");
  const [chatGroups, setChatGroups] = useState<{
    groups: readonly Group[];
    activeGroupId: string | null;
  }>({ groups: [], activeGroupId: null });

  const handleGroupsChange = useCallback(
    (groups: readonly Group[], activeGroupId: string | null) => {
      setChatGroups({ groups, activeGroupId });
    },
    [],
  );

  const railItems = useMemo(
    () =>
      createDefaultRailItems({
        profileAvatar: (
          <UserAvatar
            nickname={profile.nickname}
            avatarDataUrl={profile.avatarDataUrl}
            size={32}
          />
        ),
      }),
    [profile.nickname, profile.avatarDataUrl],
  );

  const needsAgentSettings = page === "extensions" || page === "chat";
  const dispatch = useDispatchSettings();
  const agentSettings = useAgentSettings(needsAgentSettings);
  const selectPage = (id: Page) => {
    if (id !== "profile") lastContentPage.current = id;
    setSettingsOpen(false);
    setPage(id);
  };
  const toggleSettings = () => {
    if (page === "profile") {
      setPage(lastContentPage.current);
      setSettingsOpen(true);
      return;
    }
    if (page) setSettingsOpen((open) => !open);
  };

  useEffect(() => {
    if (!isTauri()) return;
    let stopped = false;
    let revision = 0;
    const applyDestination = (destination: Destination) => {
      const nextPage = destination === "hud-settings" ? "hud" : destination;
      if (nextPage !== "profile") lastContentPage.current = nextPage;
      setPage(nextPage);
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
          toggleSettings();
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
          if (id === "settings") toggleSettings();
          if (
            id === "hud" ||
            id === "chat" ||
            id === "extensions" ||
            id === "profile"
          )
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
            activities={dispatch.view?.activities}
            headerAction={<PauseDispatch dispatch={dispatch} compact />}
            onOpenSettings={() => setSettingsOpen(true)}
            onGroupsChange={handleGroupsChange}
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
        {page === "profile" && (
          <section className="constella-main-page" aria-label="个人中心">
            <ProfilePage
              dark={props.theme === "dark"}
              groups={chatGroups.groups}
              currentGroupId={chatGroups.activeGroupId}
            />
          </section>
        )}
      </div>
    </div>
  );
}

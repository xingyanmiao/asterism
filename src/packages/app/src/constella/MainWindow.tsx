import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ComponentProps,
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
import { ConstellaSettings, type SettingsGroup } from "./ConstellaSettings";
import { useAgentSettings } from "./use-agent-settings";
import "./main-window.css";

type Page = "hud" | "chat" | "extensions" | "settings" | "profile";
type Destination = Page | "hud-settings";

type MainWindowProps = ComponentProps<typeof StatisticsWindow> & {
  settings: Omit<
    ComponentProps<typeof ConstellaSettings>,
    "group" | "onGroupChange" | "onOpenMembers" | "dispatch"
  >;
};

export default function MainWindow(props: MainWindowProps) {
  return (
    <ProfileProvider>
      <MainWindowContent {...props} />
    </ProfileProvider>
  );
}

function MainWindowContent({ settings, ...props }: MainWindowProps) {
  const { profile } = useProfile();
  const [page, setPage] = useState<Page | null>(() =>
    isTauri() ? null : "chat",
  );
  const [settingsGroup, setSettingsGroup] = useState<SettingsGroup>("general");
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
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
  const selectPage = useCallback((id: Page) => {
    setGroupInfoOpen(false);
    setPage(id);
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    let stopped = false;
    let revision = 0;
    const applyDestination = (destination: Destination) => {
      if (destination === "hud-settings") {
        setSettingsGroup("display");
        selectPage("settings");
      } else {
        selectPage(destination);
      }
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
  }, [selectPage]);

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
          selectPage("chat");
          break;
        case "2":
          selectPage("extensions");
          break;
        case "3":
          selectPage("hud");
          break;
        case ",":
          selectPage("settings");
          break;
        default:
          return;
      }
      event.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectPage]);

  return (
    <div className="constella-main constella-colors" data-theme={props.theme}>
      <IconRail
        items={railItems}
        activeId={page ?? ""}
        onSelect={(id) => {
          if (
            id === "hud" ||
            id === "chat" ||
            id === "extensions" ||
            id === "settings" ||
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
          hidden={page !== "hud"}
          aria-label="用量"
        >
          <StatisticsWindow
            {...props}
            windowActive={props.windowActive && page === "hud"}
          />
        </section>
        {page === "settings" && (
          <section className="constella-main-page" aria-label="设置">
            <ConstellaSettings
              {...settings}
              group={settingsGroup}
              onGroupChange={setSettingsGroup}
              onOpenMembers={() => selectPage("extensions")}
              dispatch={dispatch}
            />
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
            onOpenGroupInfo={() => setGroupInfoOpen(true)}
            onGroupsChange={handleGroupsChange}
            renderSettings={
              page === "chat" && groupInfoOpen
                ? (group, mutate) =>
                    group ? (
                      <GroupSettings
                        key={group.id}
                        group={group}
                        mutate={mutate}
                        onClose={() => setGroupInfoOpen(false)}
                        dispatch={dispatch}
                        settings={agentSettings}
                      />
                    ) : (
                      <div className="constella-settings-message">
                        <button
                          type="button"
                          onClick={() => setGroupInfoOpen(false)}
                        >
                          返回群聊
                        </button>
                        <p>暂无可设置的当前群。</p>
                      </div>
                    )
                : undefined
            }
          />
        </section>
        {page === "extensions" && (
          <section className="constella-main-page" aria-label="成员">
            <Extensions
              settings={agentSettings}
              dispatch={dispatch}
              snapshot={props.snapshot}
              active={props.windowActive && !props.demo}
              onOpenUsage={() => selectPage("hud")}
              dark={props.theme === "dark"}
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

import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import { GuideLayer } from "../guide/GuideLayer";
import { openSettingsSteps } from "../guide/steps";
import type { SettingsStep } from "../guide/plan";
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
import { useConstellaHudData } from "../lib/use-constella-hud-data";
import { ConstellaUsage, type UsageTarget } from "./UsageOverview";
import type { MemberAccountSettings } from "./extensions/MemberCard";
import { useAgentSettings } from "./use-agent-settings";
import "./main-window.css";

type Page = "hud" | "chat" | "extensions" | "settings" | "profile";
type Destination = Page | "hud-settings";

const guideSteps: SettingsStep[] = [
  ...openSettingsSteps.filter((step) => step.page === "display"),
  {
    id: "agents-page",
    page: "extensions",
    anchor: "agents-list",
    title: ["Members", "成员"],
    body: [
      "Open a member’s details to view its accounts and settings.",
      "打开成员卡片的详情，查看账号和设置。",
    ],
  },
  {
    id: "valuation-prices",
    page: "prices",
    anchor: "valuation-prices",
    title: ["Valuation prices", "估值单价"],
    body: [
      "Expand this section to see the prices used for estimates.",
      "展开这里查看用量估算所用的单价。",
    ],
  },
];

type MainWindowProps = Omit<
  ComponentProps<typeof StatisticsWindow>,
  "overview" | "footer" | "coveredLiveQuotas"
> & {
  version: string;
  memberAccounts: MemberAccountSettings;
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

function MainWindowContent({
  settings,
  memberAccounts,
  version,
  ...props
}: MainWindowProps) {
  const { profile } = useProfile();
  const [page, setPage] = useState<Page | null>(() =>
    isTauri() ? null : "chat",
  );
  const hasSelectedPage = useRef(false);
  const [usageTarget, setUsageTarget] = useState<UsageTarget | null>(null);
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
    hasSelectedPage.current = true;
    setGroupInfoOpen(false);
    if (id !== "hud") setUsageTarget(null);
    setPage(id);
  }, []);

  const usageActive = props.windowActive && page === "hud";
  const hud = useConstellaHudData(
    props.windowActive &&
      !props.demo &&
      (page === "extensions" || page === "hud"),
  );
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
        if (!stopped && before === revision && !hasSelectedPage.current)
          applyDestination(initial);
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

  const navigateGuide = useCallback(
    (destination: string) => {
      if (destination === "general" || destination === "display") {
        setSettingsGroup(destination);
        selectPage("settings");
      } else if (destination === "extensions" || destination === "agents") {
        selectPage("extensions");
      } else if (destination === "prices") {
        selectPage("hud");
      }
    },
    [selectPage],
  );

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
          <ConstellaUsage
            {...props}
            windowActive={usageActive}
            hud={props.demo ? null : hud.data}
            prices={settings.settingsProps}
            target={usageTarget}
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
              memberAccounts={memberAccounts}
              hud={hud}
              onOpenUsage={(target) => {
                setUsageTarget(target);
                selectPage("hud");
              }}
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
      {!props.demo && (
        <GuideLayer
          snapshot={props.snapshot}
          settingsProps={settings.settingsProps}
          version={version}
          steps={guideSteps}
          setPage={navigateGuide}
        />
      )}
    </div>
  );
}

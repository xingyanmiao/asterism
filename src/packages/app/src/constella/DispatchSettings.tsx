import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { displayNameForId } from "../chat/members";
import type { Group } from "../chat/types";
import type { LocalToolKind } from "./extensions/types";
import type { DispatchActivity } from "./rehearsal";
import "./dispatch-settings.css";

type Limits = { daily: number; hourly: number };
type Overrides = Partial<Record<LocalToolKind, Partial<Limits>>>;
type DispatchConfig = {
  version: 2;
  paused: boolean;
  globalHourly: number;
  concurrent: number;
  chainWakes: number;
  chainDepth: number;
  agents: Record<LocalToolKind, Limits & { live: boolean }>;
  groups: Record<string, Overrides>;
};

type ConfigView = {
  settings: DispatchConfig;
  notice: string | null;
  activities: DispatchActivity[];
  circuitNotice: string | null;
};

const agents = (
  ["claude-code", "codex", "cursor", "opencode", "antigravity"] as const
).map((id) => [id, displayNameForId(id)] as const);
const totals = [
  ["globalHourly", "全局每小时上限"],
  ["concurrent", "同时运行上限"],
  ["chainWakes", "每个任务链叫醒上限"],
  ["chainDepth", "任务链深度上限"],
] as const;

export function useDispatchSettings() {
  const [view, setView] = useState<ConfigView>();
  const [error, setError] = useState<string>();
  const [readError, setReadError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  const request = useRef(0);
  const saving = useRef(false);

  async function update(args: {
    settings?: DispatchConfig;
    paused?: boolean;
    claudeLive?: boolean;
    codexLive?: boolean;
  }) {
    if (!isTauri()) return;
    if (saving.current) return;
    saving.current = true;
    const id = ++request.current;
    setBusy(true);
    try {
      const next = await invoke<ConfigView>("constella_dispatch_config", args);
      if (request.current === id) setView(next);
      setError(undefined);
      setReadError(undefined);
      if (args.settings) setRevision((value) => value + 1);
    } catch (failure) {
      setError(String(failure));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!isTauri()) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      const id = request.current;
      try {
        if (saving.current) return;
        const next = await invoke<ConfigView>("constella_dispatch_config");
        if (!stopped && !saving.current && id === request.current) {
          setView(next);
          setReadError(undefined);
        }
      } catch (failure) {
        if (!stopped && id === request.current) setReadError(String(failure));
      } finally {
        if (!stopped) timer = setTimeout(refresh, 1000);
      }
    }
    void refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);

  return { view, error: error ?? readError, busy, revision, update };
}

export type DispatchSettingsState = ReturnType<typeof useDispatchSettings>;

export function PauseDispatch({
  dispatch,
  compact = false,
}: {
  dispatch: DispatchSettingsState;
  compact?: boolean;
}) {
  const paused = dispatch.view?.settings.paused ?? false;
  return (
    <button
      type="button"
      className={compact ? "constella-dispatch-pause" : "constella-ext__select"}
      data-paused={paused}
      data-running={dispatch.view?.activities.some(
        (activity) => activity.status === "working",
      )}
      aria-pressed={paused}
      disabled={dispatch.busy || !dispatch.view}
      onClick={() => void dispatch.update({ paused: !paused })}
    >
      {paused ? (compact ? "已暂停 · 恢复" : "已全部暂停 · 恢复") : "全部暂停"}
    </button>
  );
}

export function DispatchSettings({
  dispatch,
  group,
}: {
  dispatch: DispatchSettingsState;
  group?: Group;
}) {
  const settings = dispatch.view?.settings;
  const overrides = group ? settings?.groups[group.id] : undefined;

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || dispatch.busy) return;
    const data = new FormData(event.currentTarget);
    const value = (name: string) => {
      const raw = data.get(name);
      return typeof raw === "string" && raw !== "" ? Number(raw) : undefined;
    };
    const next = structuredClone(settings);
    if (group) {
      const updated: Overrides = { ...overrides };
      for (const [id] of agents) {
        if (!group.members.some((member) => member.id === id)) continue;
        const daily = value(`${id}-daily`);
        const hourly = value(`${id}-hourly`);
        if (daily !== undefined || hourly !== undefined)
          updated[id] = { daily, hourly };
        else delete updated[id];
      }
      if (Object.keys(updated).length) next.groups[group.id] = updated;
      else delete next.groups[group.id];
    } else {
      for (const [id] of totals) next[id] = value(id) ?? settings[id];
      for (const [id] of agents) {
        next.agents[id] = {
          live: settings.agents[id].live,
          daily: value(`${id}-daily`) ?? settings.agents[id].daily,
          hourly: value(`${id}-hourly`) ?? settings.agents[id].hourly,
        };
      }
    }
    void dispatch.update({ settings: next });
  }

  const numberInput = (name: string, initial?: number, inherited?: number) => (
    <input
      className="constella-ext__select"
      type="number"
      name={name}
      min={0}
      max={4294967295}
      step={1}
      defaultValue={initial}
      placeholder={inherited?.toString()}
      required={!group}
    />
  );

  return (
    <section className="constella-dispatch-settings">
      <h2>{group ? "本群成员上限" : "主管权限与刹车"}</h2>
      {!settings ? (
        <button
          type="button"
          disabled={dispatch.busy}
          onClick={() => void dispatch.update({})}
        >
          读取刹车设置
        </button>
      ) : (
        <>
          {!group && <PauseDispatch dispatch={dispatch} />}
          {!group && dispatch.view?.circuitNotice && (
            <p role="alert">{dispatch.view.circuitNotice}</p>
          )}
          {group && <p>留空时使用全局上限。</p>}
          <form key={dispatch.revision} onSubmit={save}>
            <fieldset disabled={dispatch.busy}>
              {!group &&
                totals.map(([id, label]) => (
                  <label key={id}>
                    {label}
                    {numberInput(id, settings[id])}
                  </label>
                ))}
              {agents
                .filter(
                  ([id]) =>
                    !group || group.members.some((member) => member.id === id),
                )
                .map(([id, name]) => (
                  <div className="constella-dispatch-limits" key={id}>
                    <strong>{name}</strong>
                    {(["daily", "hourly"] as const).map((period) => (
                      <label key={period}>
                        {period === "daily" ? "每天" : "每小时"}
                        {numberInput(
                          `${id}-${period}`,
                          group
                            ? overrides?.[id]?.[period]
                            : settings.agents[id][period],
                          group ? settings.agents[id][period] : undefined,
                        )}
                      </label>
                    ))}
                    {!group && (
                      <label
                        className="constella-dispatch-live"
                        data-locked={id !== "claude-code" && id !== "codex"}
                        title={
                          id !== "claude-code" && id !== "codex"
                            ? "下一阶段开放"
                            : undefined
                        }
                      >
                        <input
                          type="checkbox"
                          role="switch"
                          checked={
                            (id === "claude-code" || id === "codex") &&
                            settings.agents[id].live
                          }
                          disabled={
                            dispatch.busy ||
                            (id !== "claude-code" && id !== "codex")
                          }
                          onChange={(event) =>
                            void dispatch.update(
                              id === "codex"
                                ? { codexLive: event.target.checked }
                                : { claudeLive: event.target.checked },
                            )
                          }
                          aria-label={`${name} 真实叫醒`}
                          aria-describedby={`dispatch-live-${id}`}
                        />
                        <span>真实叫醒</span>
                        <small id={`dispatch-live-${id}`}>
                          {id === "claude-code" || id === "codex"
                            ? "打开后会真的启动这个 Agent，消耗它的额度"
                            : "下一阶段开放"}
                        </small>
                      </label>
                    )}
                  </div>
                ))}
              <button type="submit" className="constella-ext__select">
                保存刹车设置
              </button>
            </fieldset>
          </form>
        </>
      )}
    </section>
  );
}

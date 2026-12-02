import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useState, type FormEvent } from "react";
import type { Group } from "../chat/types";
import type { LocalToolKind } from "./extensions/types";
import "./dispatch-settings.css";

type Limits = { daily: number; hourly: number };
type Overrides = Partial<Record<LocalToolKind, Partial<Limits>>>;
type DispatchConfig = {
  version: 1;
  paused: boolean;
  globalHourly: number;
  concurrent: number;
  chainWakes: number;
  chainDepth: number;
  agents: Record<LocalToolKind, Limits>;
  groups: Record<string, Overrides>;
};
type ConfigView = { settings: DispatchConfig; notice: string | null };

const agents = [
  ["claude-code", "Claude"],
  ["codex", "Codex"],
  ["cursor", "Cursor"],
  ["opencode", "OpenCode"],
  ["antigravity", "Gemini"],
] as const;
const totals = [
  ["globalHourly", "全局每小时上限"],
  ["concurrent", "同时运行上限"],
  ["chainWakes", "每个任务链叫醒上限"],
  ["chainDepth", "任务链深度上限"],
] as const;

export function useDispatchSettings() {
  const [view, setView] = useState<ConfigView>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  async function update(args: { settings?: DispatchConfig; paused?: boolean }) {
    if (!isTauri()) return;
    setBusy(true);
    try {
      setView(await invoke<ConfigView>("constella_dispatch_config", args));
      setError(undefined);
      if (args.settings) setRevision((value) => value + 1);
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void update({});
  }, []);

  return { view, error, busy, revision, update };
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

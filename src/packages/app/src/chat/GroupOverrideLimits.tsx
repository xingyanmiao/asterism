import { useEffect, useId, useState, type FormEvent } from "react";
import type { LimitOverride, LimitValues } from "./group-info-helpers";

export interface GroupOverrideLimitsProps {
  globalLimits?: LimitValues;
  limitOverride?: LimitOverride;
  limitsInherited: boolean;
  dispatchBusy: boolean;
  dispatchReady: boolean;
  dispatchRevision: number;
  onSaveLimit: (nextLimit: LimitOverride | null) => void;
  onLoadDispatch: () => void;
}

function parseLimit(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < 0 || num > 4294967295) return undefined;
  return num;
}

export function GroupOverrideLimits({
  globalLimits,
  limitOverride,
  limitsInherited,
  dispatchBusy,
  dispatchReady,
  dispatchRevision,
  onSaveLimit,
  onLoadDispatch,
}: GroupOverrideLimitsProps) {
  const dailyId = useId();
  const hourlyId = useId();
  const [dailyDraft, setDailyDraft] = useState(
    limitOverride?.daily !== undefined ? String(limitOverride.daily) : "",
  );
  const [hourlyDraft, setHourlyDraft] = useState(
    limitOverride?.hourly !== undefined ? String(limitOverride.hourly) : "",
  );

  useEffect(() => {
    setDailyDraft(
      limitOverride?.daily !== undefined ? String(limitOverride.daily) : "",
    );
    setHourlyDraft(
      limitOverride?.hourly !== undefined ? String(limitOverride.hourly) : "",
    );
  }, [limitOverride?.daily, limitOverride?.hourly, dispatchRevision]);

  const parsedDaily = parseLimit(dailyDraft);
  const parsedHourly = parseLimit(hourlyDraft);
  const dailyInvalid = dailyDraft.trim() !== "" && parsedDaily === undefined;
  const hourlyInvalid = hourlyDraft.trim() !== "" && parsedHourly === undefined;
  const invalid = dailyInvalid || hourlyInvalid;
  const changed =
    parsedDaily !== limitOverride?.daily ||
    parsedHourly !== limitOverride?.hourly;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (dispatchBusy || invalid || !changed) return;
    if (parsedDaily === undefined && parsedHourly === undefined) {
      onSaveLimit(null);
    } else {
      onSaveLimit({
        ...(parsedDaily !== undefined ? { daily: parsedDaily } : {}),
        ...(parsedHourly !== undefined ? { hourly: parsedHourly } : {}),
      });
    }
  }

  return (
    <div className="constella-info__field">
      <div className="constella-info__label-row">
        <span className="constella-info__label">本群上限</span>
        <div className="constella-info__field-state">
          {limitsInherited ? (
            <span className="constella-info__tag constella-info__tag--inherit">
              继承默认
            </span>
          ) : (
            <>
              <span className="constella-info__tag constella-info__tag--override">
                本群覆盖
              </span>
              <button
                type="button"
                className="constella-info__link-btn"
                disabled={dispatchBusy}
                onClick={() => onSaveLimit(null)}
              >
                恢复默认
              </button>
            </>
          )}
        </div>
      </div>

      {!dispatchReady ? (
        <button
          type="button"
          className="constella-info__btn constella-info__btn--ghost"
          disabled={dispatchBusy}
          onClick={onLoadDispatch}
        >
          读取上限设置
        </button>
      ) : (
        <form className="constella-info__limits-form" onSubmit={handleSubmit}>
          <div className="constella-info__limits-grid">
            <label className="constella-info__limit-cell" htmlFor={dailyId}>
              <span>每天</span>
              <input
                id={dailyId}
                type="number"
                min={0}
                max={4294967295}
                step={1}
                className="constella-info__input constella-info__input--num"
                value={dailyDraft}
                placeholder={globalLimits ? String(globalLimits.daily) : "默认"}
                disabled={dispatchBusy}
                onChange={(event) => setDailyDraft(event.target.value)}
              />
            </label>
            <label className="constella-info__limit-cell" htmlFor={hourlyId}>
              <span>每小时</span>
              <input
                id={hourlyId}
                type="number"
                min={0}
                max={4294967295}
                step={1}
                className="constella-info__input constella-info__input--num"
                value={hourlyDraft}
                placeholder={
                  globalLimits ? String(globalLimits.hourly) : "默认"
                }
                disabled={dispatchBusy}
                onChange={(event) => setHourlyDraft(event.target.value)}
              />
            </label>
          </div>
          {invalid ? (
            <p className="constella-info__error">请输入 0 或正整数。</p>
          ) : null}
          {changed ? (
            <button
              type="submit"
              className="constella-info__btn constella-info__btn--primary"
              disabled={dispatchBusy || invalid}
            >
              {dispatchBusy ? "保存中…" : "保存上限"}
            </button>
          ) : null}
        </form>
      )}
    </div>
  );
}

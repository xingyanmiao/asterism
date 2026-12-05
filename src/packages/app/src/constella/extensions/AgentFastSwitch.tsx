import { useId } from "react";

export function AgentFastSwitch({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  const hintId = useId();
  return (
    <label className="constella-dispatch-live">
      <input
        type="checkbox"
        role="switch"
        aria-label="Fast"
        aria-describedby={hintId}
        checked={checked}
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
      <span>Fast</span>
      <small id={hintId}>更快出结果，消耗更多额度</small>
    </label>
  );
}

import { useEffect, useState } from "react";
import { formatElapsed } from "./elapsed";

export function ElapsedTime({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt]);
  return <span>{formatElapsed(startedAt, now)}</span>;
}

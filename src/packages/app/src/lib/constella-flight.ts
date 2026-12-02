import type { HUDFlight } from "@agent-hud/hud/HUDScene";
import type { HUDConfig } from "@agent-hud/hud/model";

export type IncomingHUDFlight = HUDFlight & { requiresAgentMarks?: boolean };

export function shouldPlayHUDFlight(
  flight: IncomingHUDFlight,
  config: Pick<HUDConfig, "hidesFlights" | "mode">,
  hasMark: (key: string) => boolean,
): boolean {
  if (!flight.requiresAgentMarks) return true;
  if (config.hidesFlights) return false;
  // The notch draws its own robots. Docks need both endpoints in the strip.
  if (config.mode === "notch") return true;
  return [flight.from, flight.to].every((source) =>
    hasMark(source === "codex" ? "openai" : source),
  );
}

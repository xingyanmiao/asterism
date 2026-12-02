import assert from "node:assert/strict";
import { test } from "node:test";
import { shouldPlayHUDFlight } from "../src/lib/constella-flight.ts";

const report = {
  lane: "constella:group|claude|codex",
  from: "codex",
  to: "claude",
  fromLeft: false,
  arrives: false,
  falls: false,
  requiresAgentMarks: true,
};
const dock = { mode: "simple", hidesFlights: false } as const;

test("a dock plays a group message only if both agent marks are present", () => {
  assert.equal(
    shouldPlayHUDFlight(report, dock, () => false),
    false,
  );
  assert.equal(
    shouldPlayHUDFlight(report, dock, (key) => key === "claude"),
    false,
  );
  assert.equal(
    shouldPlayHUDFlight(report, dock, (key) => key === "openai"),
    false,
  );
  assert.equal(
    shouldPlayHUDFlight(report, dock, (key) =>
      ["openai", "claude"].includes(key),
    ),
    true,
  );
});

test("hidden flights are dropped, and the notch supplies its own marks", () => {
  const notch = { ...dock, mode: "notch" } as const;
  assert.equal(
    shouldPlayHUDFlight(report, notch, () => false),
    true,
  );
  assert.equal(
    shouldPlayHUDFlight(report, { ...notch, hidesFlights: true }, () => true),
    false,
  );
  assert.equal(
    shouldPlayHUDFlight(report, { ...dock, hidesFlights: true }, () => true),
    false,
  );
});

test("official flights still support endpoints without dock marks", () => {
  assert.equal(
    shouldPlayHUDFlight(
      { ...report, from: "person", requiresAgentMarks: undefined },
      dock,
      () => false,
    ),
    true,
  );
});

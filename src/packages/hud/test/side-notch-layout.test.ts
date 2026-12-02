import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultHUDConfig,
  type HUDConfig,
  type HUDEdge,
  type HUDVendor,
} from "../src/model.ts";
import {
  SIDE_NOTCH_STRIP_PAD_DEFAULT,
  SIDE_NOTCH_STRIP_PAD_MAX,
  SIDE_NOTCH_STRIP_PAD_MIN,
  SIMPLE_GAP_SCALE_MAX,
  SIMPLE_SIZE_MAX,
  sideNotchExpandedMetrics,
  sideNotchExpandedSize,
  sideNotchIconSize,
  sideNotchMaxStripLength,
  SIDE_NOTCH_BASE_SIZE,
  sideNotchNarrowStripSize,
  sideNotchNarrowStripSpec,
} from "../src/scene/side-notch-layout.ts";
import { logoStrip, restShape, restZone } from "../src/scene/rest.ts";
import { restingDockStyle } from "../src/scene/rest-style.ts";

const EDGES: readonly HUDEdge[] = ["top", "right", "bottom", "left"];
const COUNTS = [1, 2, 3, 4, 5, 6, 8] as const;
const SCREEN = { width: 1440, height: 900 };

const isHorizontal = (edge: HUDEdge) => edge === "top" || edge === "bottom";

function makeVendors(count: number): HUDVendor[] {
  const labels = ["42%", "-¥0.02", "免费", "98%", "—", "100%", "15%", "-¥1.20"];
  return Array.from({ length: count }, (_, index) => ({
    key: `agent-${index}`,
    name: `Agent ${index}`,
    used: index % 2 === 0 ? 42 : null,
    heldUsed: null,
    level: "normal",
    working: 0,
    waiting: 0,
    balance: null,
    usage: null,
    constellaLabel: labels[index % labels.length],
    quotas: [],
    sessions: [],
  }));
}

function makeConfig(overrides: Partial<HUDConfig> = {}): HUDConfig {
  return {
    ...defaultHUDConfig,
    mode: "simple",
    autoHide: true,
    restStyle: "logos",
    ...overrides,
  };
}

function parkedStrip(
  edge: HUDEdge,
  width: number,
  height: number,
  offset = 0.5,
) {
  return {
    x:
      edge === "left"
        ? 0
        : edge === "right"
          ? SCREEN.width - width
          : Math.round((SCREEN.width - width) * offset),
    y:
      edge === "top"
        ? 0
        : edge === "bottom"
          ? SCREEN.height - height
          : Math.round((SCREEN.height - height) * offset),
    width,
    height,
  };
}

test("expanded panel length always equals max-spacing narrow strip length across vertical, horizontal, and icon counts", () => {
  for (const edge of EDGES) {
    for (const count of COUNTS) {
      const baseNarrow = sideNotchNarrowStripSize(edge, count, {
        simpleSize: SIDE_NOTCH_BASE_SIZE,
        simpleGapScale: SIMPLE_GAP_SCALE_MAX,
      });
      const biggest = sideNotchNarrowStripSize(edge, count, {
        simpleSize: SIMPLE_SIZE_MAX,
        simpleGapScale: SIMPLE_GAP_SCALE_MAX,
        simpleStripPad: SIDE_NOTCH_STRIP_PAD_MAX,
      });
      const expanded = sideNotchExpandedSize(edge, count);
      const expectedLength = sideNotchMaxStripLength(count, edge);

      assert.equal(expanded.length, expectedLength, `${edge} x${count}`);
      assert.ok(expectedLength >= baseNarrow.length, `${edge} x${count}`);
      if (count > 1 && !isHorizontal(edge))
        assert.ok(expectedLength < biggest.length, `${edge} x${count}`);
      if (isHorizontal(edge)) {
        assert.equal(expanded.width, expectedLength, `${edge} x${count}`);
      } else {
        assert.equal(expanded.height, expectedLength, `${edge} x${count}`);
      }
    }
  }

  // Empty vendor list falls back to a positive, non-zero length.
  assert.ok(sideNotchMaxStripLength(0) > 0);
  assert.equal(
    sideNotchExpandedSize("right", 0).height,
    sideNotchMaxStripLength(0, "right"),
  );
  assert.equal(
    sideNotchExpandedSize("top", 0).width,
    sideNotchMaxStripLength(0, "top"),
  );
});

test("expanded panel is a fixed size unless the strip is longer, and never shrinks", () => {
  const sizes = [20, 22, 36, 48, 60];
  const gaps = [0.1, 0.25, 0.45, 0.6];
  const pads = [
    SIDE_NOTCH_STRIP_PAD_MIN,
    SIDE_NOTCH_STRIP_PAD_DEFAULT,
    SIDE_NOTCH_STRIP_PAD_MAX,
  ];

  for (const edge of EDGES) {
    for (const count of [1, 3, 5, 8]) {
      const vendors = makeVendors(count);
      const baseline = sideNotchExpandedMetrics(makeConfig({ edge }), vendors);

      for (const simpleSize of sizes) {
        for (const simpleGapScale of gaps) {
          for (const simpleStripPad of pads) {
            const cfg = makeConfig({
              edge,
              simpleSize,
              simpleGapScale,
              simpleStripPad,
            });
            const expanded = sideNotchExpandedMetrics(cfg, vendors);
            const narrow = sideNotchNarrowStripSize(edge, count, cfg);

            const along = isHorizontal(edge) ? "width" : "height";
            const across = isHorizontal(edge) ? "height" : "width";
            assert.equal(expanded[across], baseline[across]);
            assert.equal(
              expanded[along],
              Math.max(baseline[along], narrow.length),
            );
            assert.ok(
              (isHorizontal(edge) ? expanded.width : expanded.height) >=
                narrow.length,
              `${edge} x${count} size=${simpleSize} gap=${simpleGapScale}`,
            );
            assert.ok(
              (isHorizontal(edge) ? expanded.height : expanded.width) >
                narrow.depth,
              `${edge} x${count} pad=${simpleStripPad}`,
            );
          }
        }
      }
    }
  }
});

test("narrow strip width slider controls cross-axis protrusion only and defaults slimmer than max", () => {
  assert.equal(defaultHUDConfig.simpleStripPad, SIDE_NOTCH_STRIP_PAD_DEFAULT);
  assert.ok(defaultHUDConfig.simpleStripPad > SIDE_NOTCH_STRIP_PAD_MIN);
  assert.ok(defaultHUDConfig.simpleStripPad < SIDE_NOTCH_STRIP_PAD_MAX);

  const icon = sideNotchIconSize(defaultHUDConfig.simpleSize);
  assert.equal(icon, 24);

  const narrowest = sideNotchNarrowStripSpec({
    simpleSize: 22,
    simpleGapScale: 0.45,
    simpleStripPad: SIDE_NOTCH_STRIP_PAD_MIN,
  });
  const defaultSpec = sideNotchNarrowStripSpec({
    simpleSize: 22,
    simpleGapScale: 0.45,
    simpleStripPad: defaultHUDConfig.simpleStripPad,
  });
  const widest = sideNotchNarrowStripSpec({
    simpleSize: 22,
    simpleGapScale: 0.45,
    simpleStripPad: SIDE_NOTCH_STRIP_PAD_MAX,
  });

  assert.equal(narrowest.crossPad, 2);
  assert.equal(narrowest.deep, icon + 4);
  assert.equal(defaultSpec.deep, icon + 8);
  assert.equal(widest.crossPad, 8);
  assert.equal(widest.deep, icon + 16);

  // Changing width slider never alters strip length along the edge.
  for (const edge of EDGES) {
    const minBox = sideNotchNarrowStripSize(edge, 5, {
      simpleSize: 22,
      simpleGapScale: 0.45,
      simpleStripPad: SIDE_NOTCH_STRIP_PAD_MIN,
    });
    const maxBox = sideNotchNarrowStripSize(edge, 5, {
      simpleSize: 22,
      simpleGapScale: 0.45,
      simpleStripPad: SIDE_NOTCH_STRIP_PAD_MAX,
    });
    assert.equal(minBox.length, maxBox.length, edge);
    assert.ok(minBox.depth < maxBox.depth, edge);
  }

  // Out-of-bounds values clamp cleanly.
  assert.equal(
    sideNotchNarrowStripSpec({
      simpleSize: 22,
      simpleGapScale: 0.45,
      simpleStripPad: 0,
    }).crossPad,
    SIDE_NOTCH_STRIP_PAD_MIN,
  );
  assert.equal(
    sideNotchNarrowStripSpec({
      simpleSize: 22,
      simpleGapScale: 0.45,
      simpleStripPad: 99,
    }).crossPad,
    SIDE_NOTCH_STRIP_PAD_MAX,
  );
});

test("expanded rows/columns distribute evenly across fixed length and leave room for balance labels", () => {
  for (const edge of EDGES) {
    for (const count of [1, 2, 3, 5, 6]) {
      const vendors = makeVendors(count);
      const metrics = sideNotchExpandedMetrics(makeConfig({ edge }), vendors);
      const primary = isHorizontal(edge) ? metrics.width : metrics.height;

      assert.equal(metrics.centers.length, count);
      assert.equal(metrics.sideNotch, true);
      // Symmetric placement around panel midpoint.
      const firstLastSum = metrics.centers[0] + metrics.centers[count - 1];
      assert.ok(
        Math.abs(firstLastSum - primary) < 1e-6,
        `${edge} x${count}: ${firstLastSum} vs ${primary}`,
      );
      if (count > 2) {
        const pitch = metrics.centers[1] - metrics.centers[0];
        for (let i = 2; i < count; i++) {
          const nextPitch = metrics.centers[i] - metrics.centers[i - 1];
          assert.ok(
            Math.abs(nextPitch - pitch) < 1e-6,
            `${edge} x${count} step ${i}`,
          );
        }
      }
      if (!isHorizontal(edge)) {
        // Enough horizontal room for enlarged icon + "-¥0.02" / "免费" + margins.
        assert.ok(metrics.label >= 52);
        assert.ok(metrics.width >= 110);
      }
    }
  }
});

test("folded narrow strip stays flush with the expanded panel on every screen edge and uses axis-aware padding", () => {
  const vendors = makeVendors(5);
  for (const edge of EDGES) {
    for (const offset of [0, 0.5, 1]) {
      const cfg = makeConfig({ edge, offset, simpleStripPad: 3 });
      const expanded = sideNotchExpandedMetrics(cfg, vendors);
      const strip = parkedStrip(edge, expanded.width, expanded.height, offset);
      const shape = restShape(
        "logos",
        cfg,
        strip,
        edge,
        SCREEN,
        expanded,
        vendors.length,
        { sideNotch: true },
      );

      // Flush alignment on the screen-touching edge.
      if (edge === "top") assert.equal(shape.y, strip.y);
      if (edge === "bottom")
        assert.equal(shape.y + shape.height, strip.y + strip.height);
      if (edge === "left") assert.equal(shape.x, strip.x);
      if (edge === "right")
        assert.equal(shape.x + shape.width, strip.x + strip.width);

      // Axis-aware folded padding applies crossPad on the protrusion axis only.
      const logos = logoStrip(expanded, { sideNotch: true, config: cfg });
      const dockStyle = restingDockStyle({
        style: "logos",
        edge,
        folded: true,
        sideNotch: true,
        shape,
        zone: restZone(shape, edge),
        logos,
        bar: null,
        glow: null,
        reduceMotion: false,
      });
      if (isHorizontal(edge)) {
        assert.equal(dockStyle.paddingTop, 3);
        assert.equal(dockStyle.paddingBottom, 3);
        assert.equal(dockStyle.paddingLeft, logos.pad);
        assert.equal(dockStyle.paddingRight, logos.pad);
      } else {
        assert.equal(dockStyle.paddingLeft, 3);
        assert.equal(dockStyle.paddingRight, 3);
        assert.equal(dockStyle.paddingTop, logos.pad);
        assert.equal(dockStyle.paddingBottom, logos.pad);
      }
    }
  }
});

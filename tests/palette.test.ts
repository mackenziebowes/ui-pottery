import { describe, expect, test } from "bun:test";
import path from "node:path";
import {
  STOP_KEYS,
  clampOklchToSrgbGamut,
  detectAnchorStop,
  formatScale,
  formatScales,
  generateOklchScale,
  isInSrgbGamut,
  oklchToSrgbHex,
  parseColorToOklch,
  srgbHexToOklch,
} from "../scripts/gen-palette";

describe("gen-palette OKLCH engine", () => {
  test("hex <-> OKLCH round-trip accuracy", () => {
    const samples = [
      "#c4547b",
      "#3f8268",
      "#1e293b",
      "#f59e0b",
      "#ffffff",
      "#000000",
      "#3b82f6",
    ];
    for (const hex of samples) {
      const oklch = srgbHexToOklch(hex);
      const roundTripped = oklchToSrgbHex(oklch);
      expect(roundTripped).toBe(hex);
    }
  });

  test("parses #rgb, #rrggbb, and oklch() inputs", () => {
    const shortHex = parseColorToOklch("#abc");
    const longHex = parseColorToOklch("#aabbcc");
    expect(shortHex.L).toBeCloseTo(longHex.L, 6);
    expect(shortHex.C).toBeCloseTo(longHex.C, 6);
    expect(shortHex.H).toBeCloseTo(longHex.H, 6);

    const oklchPct = parseColorToOklch("oklch(65.6% 0.241 354.308deg)");
    expect(oklchPct.L).toBeCloseTo(0.656, 4);
    expect(oklchPct.C).toBeCloseTo(0.241, 4);
    expect(oklchPct.H).toBeCloseTo(354.308, 3);

    const oklchDec = parseColorToOklch("oklch(0.656 0.241 354.308)");
    expect(oklchDec.L).toBeCloseTo(0.656, 4);
    expect(oklchDec.C).toBeCloseTo(0.241, 4);
    expect(oklchDec.H).toBeCloseTo(354.308, 3);

    expect(() => parseColorToOklch("not-a-color")).toThrow();
    expect(() => parseColorToOklch("#12345")).toThrow();
  });

  test("auto-detects anchor stop for light, mid, and dark seeds", () => {
    expect(detectAnchorStop(0.98)).toBe(50);
    expect(detectAnchorStop(0.95)).toBe(100);
    expect(detectAnchorStop(0.69)).toBe(500);
    expect(detectAnchorStop(0.61)).toBe(600);
    expect(detectAnchorStop(0.4)).toBe(900);
    expect(detectAnchorStop(0.27)).toBe(950);

    const lightScale = generateOklchScale("blush", "#fde8ef");
    expect([50, 100]).toContain(lightScale.anchorStop);

    const berryScale = generateOklchScale("berry", "#c4547b");
    expect([500, 600, 700]).toContain(berryScale.anchorStop);

    const darkScale = generateOklchScale("plum", "#3d1424");
    expect([900, 950]).toContain(darkScale.anchorStop);
  });

  test("maintains strictly monotonic L decrease from 50 to 950", () => {
    const seeds = [
      ["berry", "#c4547b"],
      ["sage", "#3f8268"],
      ["mist", "#f4f6f8"],
      ["ink", "#1b1d24"],
      ["neutral", "#808080"],
    ] as const;

    for (const [name, color] of seeds) {
      const scale = generateOklchScale(name, color);
      for (let i = 1; i < STOP_KEYS.length; i++) {
        const prev = scale.stops[STOP_KEYS[i - 1]].L;
        const curr = scale.stops[STOP_KEYS[i]].L;
        expect(curr).toBeLessThan(prev);
      }
    }
  });

  test("tapers chroma at 50 and 950 and preserves seed at anchorStop", () => {
    for (const [name, hex] of [
      ["berry", "#c4547b"],
      ["sage", "#3f8268"],
    ] as const) {
      const scale = generateOklchScale(name, hex);
      const anchor = scale.stops[scale.anchorStop];

      expect(oklchToSrgbHex(anchor)).toBe(hex);
      expect(scale.stops[50].C).toBeLessThan(scale.stops[200].C);
      expect(scale.stops[200].C).toBeLessThan(scale.stops[500].C);
      expect(scale.stops[950].C).toBeLessThan(scale.stops[700].C);
    }
  });

  test("clamps out-of-gamut colors safely into sRGB", () => {
    const outOfGamut = { L: 0.7, C: 0.45, H: 150 };
    expect(isInSrgbGamut(outOfGamut)).toBe(false);

    const clamped = clampOklchToSrgbGamut(outOfGamut);
    expect(clamped.L).toBeCloseTo(0.7, 6);
    expect(clamped.H).toBeCloseTo(150, 6);
    expect(clamped.C).toBeLessThan(0.45);
    expect(isInSrgbGamut(clamped)).toBe(true);

    const scale = generateOklchScale("neon", "oklch(70% 0.45 150)");
    for (const stop of STOP_KEYS) {
      expect(isInSrgbGamut(scale.stops[stop])).toBe(true);
    }
  });

  test("formats valid :root, @theme, and json outputs for berry and sage", () => {
    const berry = generateOklchScale("berry", "#c4547b");
    const sage = generateOklchScale("sage", "#3f8268");

    const rootCss = formatScales([berry, sage], "root");
    expect(rootCss.startsWith(":root {")).toBe(true);
    expect(rootCss.endsWith("}")).toBe(true);
    for (const stop of STOP_KEYS) {
      expect(rootCss).toContain(`--berry-${stop}: oklch(`);
      expect(rootCss).toContain(`--sage-${stop}: oklch(`);
    }

    const themeCss = formatScale(berry, "theme");
    expect(themeCss.startsWith("@theme {")).toBe(true);
    for (const stop of STOP_KEYS) {
      expect(themeCss).toContain(`--color-berry-${stop}: oklch(`);
    }

    const jsonOut = formatScale(sage, "json");
    const parsed = JSON.parse(jsonOut);
    expect(parsed.name).toBe("sage");
    expect(parsed.anchorStop).toBe(sage.anchorStop);
    expect(parsed.seedOklch).toBeDefined();
    for (const stop of STOP_KEYS) {
      expect(parsed.stops[String(stop)]).toBeDefined();
    }
  });

  test("CLI produces expected :root output for berry:#c4547b", () => {
    const cwd = path.resolve(import.meta.dir, "..");
    const proc = Bun.spawnSync(
      ["bun", "scripts/gen-palette.ts", "--seed", "berry:#c4547b", "--format", "root"],
      { cwd, stdout: "pipe", stderr: "pipe" },
    );
    expect(proc.exitCode).toBe(0);
    const stdout = proc.stdout.toString();
    expect(stdout).toContain(":root {");
    expect(stdout).toContain("--berry-50: oklch(");
    expect(stdout).toContain("--berry-950: oklch(");
  });
});

export const STOP_KEYS = [
  50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950,
] as const;

export type StopKey = (typeof STOP_KEYS)[number];
export type OutputFormat = "root" | "theme" | "json";

export interface OklchColor {
  L: number;
  C: number;
  H: number;
}

export interface GeneratedScale {
  name: string;
  anchorStop: StopKey;
  seedOklch: OklchColor;
  stops: Record<StopKey, OklchColor>;
}

/**
 * Empirical Tailwind v4 OKLCH lightness curve averaged across chromatic ramps
 * (rose, pink, emerald, amber) from tailwindcss/theme.css.
 */
export const TAILWIND_V4_LIGHTNESS: Record<StopKey, number> = {
  50: 0.9765,
  100: 0.9503,
  200: 0.905,
  300: 0.8393,
  400: 0.7558,
  500: 0.6915,
  600: 0.61,
  700: 0.5255,
  800: 0.4548,
  900: 0.4025,
  950: 0.274,
};

/**
 * Empirical Tailwind v4 normalized chroma bell-curve weights across chromatic ramps
 * (peaking around 500-600, tapering to airy highlights at 50/100 and rich shadows at 900/950).
 */
export const TAILWIND_V4_CHROMA_WEIGHTS: Record<StopKey, number> = {
  50: 0.088,
  100: 0.21,
  200: 0.408,
  300: 0.662,
  400: 0.895,
  500: 0.974,
  600: 1.0,
  700: 0.876,
  800: 0.739,
  900: 0.568,
  950: 0.387,
};

/**
 * Subtle empirical hue drift (degrees) across stops, anchored at 0° at the anchor stop.
 * Highlights shift slightly cooler/lighter; shadows shift slightly deeper.
 */
const HUE_DRIFT_OFFSET: Record<StopKey, number> = {
  50: -3.5,
  100: -3.0,
  200: -2.5,
  300: -1.8,
  400: -1.0,
  500: -0.4,
  600: 0.0,
  700: 0.8,
  800: 1.5,
  900: 2.2,
  950: 3.0,
};

function srgbChannelToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearChannelToSrgb(c: number): number {
  return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
}

export function linearSrgbToOklab(
  r: number,
  g: number,
  b: number,
): { L: number; a: number; b: number } {
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);

  return {
    L: 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    a: 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    b: 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  };
}

export function oklabToLinearSrgb(
  L: number,
  a: number,
  b: number,
): { r: number; g: number; b: number } {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return {
    r: +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  };
}

export function oklabToOklch(L: number, a: number, b: number): OklchColor {
  const C = Math.hypot(a, b);
  if (C < 1e-7) {
    return { L, C: 0, H: 0 };
  }
  const H = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return { L, C, H };
}

export function oklchToOklab(color: OklchColor): {
  L: number;
  a: number;
  b: number;
} {
  const rad = (color.H * Math.PI) / 180;
  return {
    L: color.L,
    a: color.C * Math.cos(rad),
    b: color.C * Math.sin(rad),
  };
}

export function oklchToLinearSrgb(color: OklchColor): {
  r: number;
  g: number;
  b: number;
} {
  const { L, a, b } = oklchToOklab(color);
  return oklabToLinearSrgb(L, a, b);
}

export function isInSrgbGamut(color: OklchColor, eps = 1e-6): boolean {
  const { r, g, b } = oklchToLinearSrgb(color);
  return (
    r >= -eps &&
    r <= 1 + eps &&
    g >= -eps &&
    g <= 1 + eps &&
    b >= -eps &&
    b <= 1 + eps
  );
}

/**
 * Clamps an OKLCH color into the sRGB gamut by binary-searching chroma reduction
 * at constant L and H.
 */
export function clampOklchToSrgbGamut(color: OklchColor): OklchColor {
  const L = Math.min(1, Math.max(0, color.L));
  const H = ((color.H % 360) + 360) % 360;
  const C = Math.max(0, color.C);

  if (L <= 0) return { L: 0, C: 0, H };
  if (L >= 1) return { L: 1, C: 0, H };
  if (isInSrgbGamut({ L, C, H })) return { L, C, H };

  let lo = 0;
  let hi = C;
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) * 0.5;
    if (isInSrgbGamut({ L, C: mid, H }, 0)) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return { L, C: lo, H };
}

export function srgbHexToOklch(hex: string): OklchColor {
  const cleaned = hex.trim().replace(/^#/, "");
  let rHex: string;
  let gHex: string;
  let bHex: string;

  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    rHex = cleaned[0] + cleaned[0];
    gHex = cleaned[1] + cleaned[1];
    bHex = cleaned[2] + cleaned[2];
  } else if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    rHex = cleaned.slice(0, 2);
    gHex = cleaned.slice(2, 4);
    bHex = cleaned.slice(4, 6);
  } else {
    throw new Error(`Invalid hex color "${hex}". Expected #rgb or #rrggbb.`);
  }

  const r = srgbChannelToLinear(parseInt(rHex, 16) / 255);
  const g = srgbChannelToLinear(parseInt(gHex, 16) / 255);
  const b = srgbChannelToLinear(parseInt(bHex, 16) / 255);

  const lab = linearSrgbToOklab(r, g, b);
  return oklabToOklch(lab.L, lab.a, lab.b);
}

export function oklchToSrgbHex(color: OklchColor): string {
  const clamped = clampOklchToSrgbGamut(color);
  const { r, g, b } = oklchToLinearSrgb(clamped);
  const toByte = (lin: number): string => {
    const srgb = linearChannelToSrgb(Math.min(1, Math.max(0, lin)));
    const byte = Math.min(255, Math.max(0, Math.round(srgb * 255)));
    return byte.toString(16).padStart(2, "0");
  };
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

/**
 * Parses `#rgb`, `#rrggbb`, or `oklch(...)` into an OklchColor.
 */
export function parseColorToOklch(input: string): OklchColor {
  const trimmed = input.trim();
  if (trimmed.startsWith("#")) {
    return srgbHexToOklch(trimmed);
  }

  const match = trimmed.match(/^oklch\(\s*([^)]+)\s*\)$/i);
  if (!match) {
    throw new Error(
      `Unsupported color "${input}". Expected #rgb, #rrggbb, or oklch(L C H).`,
    );
  }

  const body = match[1].split("/")[0].trim();
  const parts = body.split(/[\s,]+/).filter(Boolean);
  if (parts.length < 3) {
    throw new Error(`Invalid oklch() syntax "${input}". Expected L, C, and H.`);
  }

  const rawL = parts[0];
  const L = rawL.endsWith("%")
    ? parseFloat(rawL.slice(0, -1)) / 100
    : parseFloat(rawL);
  const C = parseFloat(parts[1]);
  const rawH = parts[2].replace(/deg$/i, "");
  const H = ((parseFloat(rawH) % 360) + 360) % 360;

  if (!Number.isFinite(L) || !Number.isFinite(C) || !Number.isFinite(H)) {
    throw new Error(`Invalid numeric values in oklch() color "${input}".`);
  }
  if (L < 0 || L > 1 || C < 0) {
    throw new Error(`Out-of-range oklch() values in "${input}".`);
  }

  return { L, C, H };
}

/**
 * Auto-detects the nearest Tailwind v4 stop (50..950) from the seed's luminance L.
 */
export function detectAnchorStop(L: number): StopKey {
  let bestStop: StopKey = STOP_KEYS[0];
  let bestDist = Infinity;

  for (const stop of STOP_KEYS) {
    const dist = Math.abs(L - TAILWIND_V4_LIGHTNESS[stop]);
    if (dist < bestDist) {
      bestDist = dist;
      bestStop = stop;
    }
  }
  return bestStop;
}

function synthesizeLightness(
  stopIndex: number,
  anchorIndex: number,
  seedL: number,
): number {
  if (stopIndex === anchorIndex) {
    return seedL;
  }

  const targetStop = STOP_KEYS[stopIndex];
  const anchorStop = STOP_KEYS[anchorIndex];
  const twTarget = TAILWIND_V4_LIGHTNESS[targetStop];
  const twAnchor = TAILWIND_V4_LIGHTNESS[anchorStop];

  if (stopIndex < anchorIndex) {
    // Interpolate between 50 (lightest) and anchorStop using Tailwind's relative spacing.
    const twTop = TAILWIND_V4_LIGHTNESS[50];
    const topL = Math.max(twTop, seedL);
    const denom = twTop - twAnchor;
    if (denom <= 1e-6) return topL;
    const t = (twTop - twTarget) / denom;
    return topL + t * (seedL - topL);
  }

  // Interpolate between anchorStop and 950 (darkest) using Tailwind's relative spacing.
  const twBottom = TAILWIND_V4_LIGHTNESS[950];
  const bottomL = Math.min(twBottom, seedL);
  const denom = twAnchor - twBottom;
  if (denom <= 1e-6) return bottomL;
  const t = (twAnchor - twTarget) / denom;
  return seedL + t * (bottomL - seedL);
}

/**
 * Generates an 11-stop (50..950) OKLCH scale anchored at the seed color's nearest stop.
 */
export function generateOklchScale(
  name: string,
  seedColor: string,
): GeneratedScale {
  if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(name)) {
    throw new Error(
      `Invalid scale name "${name}". Use alphanumeric, '-' or '_' starting with a letter.`,
    );
  }

  const parsed = parseColorToOklch(seedColor);
  const seedOklch = clampOklchToSrgbGamut(parsed);
  const anchorStop = detectAnchorStop(seedOklch.L);
  const anchorIndex = STOP_KEYS.indexOf(anchorStop);
  const anchorWeight = TAILWIND_V4_CHROMA_WEIGHTS[anchorStop];
  const anchorHueDrift = HUE_DRIFT_OFFSET[anchorStop];

  // Cap implied peak chroma to avoid extreme oversaturation when anchoring at 50/950.
  const impliedPeakC =
    seedOklch.C < 1e-6 ? 0 : Math.min(0.32, seedOklch.C / anchorWeight);

  const stops = {} as Record<StopKey, OklchColor>;

  for (let i = 0; i < STOP_KEYS.length; i++) {
    const stop = STOP_KEYS[i];
    if (stop === anchorStop) {
      stops[stop] = { ...seedOklch };
      continue;
    }

    const L = synthesizeLightness(i, anchorIndex, seedOklch.L);
    const C = impliedPeakC * TAILWIND_V4_CHROMA_WEIGHTS[stop];
    const H =
      C < 1e-6
        ? 0
        : (((seedOklch.H + (HUE_DRIFT_OFFSET[stop] - anchorHueDrift)) % 360) +
            360) %
          360;

    stops[stop] = clampOklchToSrgbGamut({ L, C, H });
  }

  return {
    name,
    anchorStop,
    seedOklch,
    stops,
  };
}

export function formatOklchCss(color: OklchColor): string {
  const pct = (color.L * 100).toFixed(1);
  const c = Number(color.C.toFixed(4));
  const h = Number(color.H.toFixed(2));
  return `oklch(${pct}% ${c} ${h})`;
}

export function formatScale(
  scale: GeneratedScale,
  format: OutputFormat,
): string {
  return formatScales([scale], format);
}

export function formatScales(
  scales: GeneratedScale[],
  format: OutputFormat,
): string {
  if (format === "json") {
    if (scales.length === 1) {
      return JSON.stringify(scales[0], null, 2);
    }
    return JSON.stringify(
      Object.fromEntries(scales.map((s) => [s.name, s])),
      null,
      2,
    );
  }

  const prefix = format === "theme" ? "--color-" : "--";
  const blockHeader = format === "theme" ? "@theme {" : ":root {";
  const lines: string[] = [blockHeader];

  for (const scale of scales) {
    for (const stop of STOP_KEYS) {
      lines.push(
        `  ${prefix}${scale.name}-${stop}: ${formatOklchCss(scale.stops[stop])};`,
      );
    }
  }

  lines.push("}");
  return lines.join("\n");
}

function parseCliArgs(argv: string[]): {
  seeds: Array<{ name: string; color: string }>;
  format: OutputFormat;
} {
  const seeds: Array<{ name: string; color: string }> = [];
  let format: OutputFormat = "root";

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--seed") {
      const value = argv[++i];
      if (!value) {
        throw new Error("--seed requires <name>:<color>");
      }
      const colonIdx = value.indexOf(":");
      if (colonIdx <= 0 || colonIdx === value.length - 1) {
        throw new Error(`Invalid --seed "${value}". Expected <name>:<color>.`);
      }
      seeds.push({
        name: value.slice(0, colonIdx),
        color: value.slice(colonIdx + 1),
      });
    } else if (arg === "--format") {
      const value = argv[++i];
      if (value !== "root" && value !== "theme" && value !== "json") {
        throw new Error(
          `Invalid --format "${value}". Expected root, theme, or json.`,
        );
      }
      format = value;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: bun scripts/gen-palette.ts --seed <name>:<color> [--seed ...] [--format root|theme|json]",
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument "${arg}".`);
    }
  }

  if (seeds.length === 0) {
    throw new Error("At least one --seed <name>:<color> is required.");
  }

  return { seeds, format };
}

if (import.meta.main) {
  try {
    const { seeds, format } = parseCliArgs(process.argv.slice(2));
    const scales = seeds.map((s) => generateOklchScale(s.name, s.color));
    console.log(formatScales(scales, format));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

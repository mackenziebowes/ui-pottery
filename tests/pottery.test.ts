import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { lintAtomDir } from "../scripts/lint-atoms";
import { generateRegistry } from "../scripts/gen-registry";
import { generateTokensMarkdown } from "../scripts/gen-tokens";

const tempDirs: string[] = [];

function makeTempAtom(
  name: string,
  files: Record<string, string>,
): { root: string; atomDir: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ui-pottery-test-"));
  tempDirs.push(root);
  const atomDir = path.join(root, name);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(atomDir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
  return { root, atomDir };
}

function goldenFiles(): Record<string, string> {
  return {
    "index.tsx": `import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { TickUpView, TickDownView, SteadyView } from "./views";
import { DEFAULT_FORMAT, TabularCounterState, deriveTransitionState, SETTLE_MS } from "./utils";

export const TabularCounterPropsSchema = z.object({
  value: z.number(),
  previousValue: z.number().optional(),
  ariaLabel: z.string(),
});

export interface TabularCounterProps {
  value: number;
  previousValue?: number;
  format?: (n: number) => string;
  ariaLabel: string;
}

export const componentMeta = {
  name: "TabularCounter",
  tier: "atom",
  useWhen:
    "Displaying any live numeric readout that changes in response to user action without layout shift.",
  avoidWhen:
    "Static reference numbers inside prose or multi-metric summary tables.",
  example: \`<TabularCounter value={readinessPoints} ariaLabel="Readiness Bank points" />\`,
} as const;

export function TabularCounter({
  value,
  previousValue,
  format = DEFAULT_FORMAT,
  ariaLabel,
}: TabularCounterProps) {
  const lastValueRef = useRef<number>(previousValue ?? value);
  const [state, setState] = useState<TabularCounterState>(() =>
    deriveTransitionState(value, previousValue ?? value, format),
  );

  useEffect(() => {
    const baseline = previousValue ?? lastValueRef.current;
    lastValueRef.current = value;
    const next = deriveTransitionState(value, baseline, format);
    setState(next);
    if (next.kind === "steady") return;
    const timer = window.setTimeout(() => {
      setState({ kind: "steady", formatted: format(value) });
    }, SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [value, previousValue, format]);

  switch (state.kind) {
    case "steady":
      return <SteadyView formatted={state.formatted} ariaLabel={ariaLabel} />;
    case "tick_up":
      return <TickUpView formatted={state.formatted} deltaText={state.deltaText} ariaLabel={ariaLabel} />;
    case "tick_down":
      return <TickDownView formatted={state.formatted} deltaText={state.deltaText} ariaLabel={ariaLabel} />;
  }
}
`,
    "views/index.tsx": `export { SteadyView } from "./SteadyView";
export { TickUpView } from "./TickUpView";
export { TickDownView } from "./TickDownView";
`,
    "views/SteadyView.tsx": `export function SteadyView({ formatted, ariaLabel }: { formatted: string; ariaLabel: string }) {
  return <span aria-label={ariaLabel} className="tabular-nums">{formatted}</span>;
}
`,
    "views/TickUpView.tsx": `export function TickUpView({ formatted, deltaText, ariaLabel }: { formatted: string; deltaText: string; ariaLabel: string }) {
  return <span aria-label={ariaLabel} className="tabular-nums">{formatted}{deltaText}</span>;
}
`,
    "views/TickDownView.tsx": `export function TickDownView({ formatted, deltaText, ariaLabel }: { formatted: string; deltaText: string; ariaLabel: string }) {
  return <span aria-label={ariaLabel} className="tabular-nums">{formatted}{deltaText}</span>;
}
`,
    "utils/index.tsx": `import { z } from "zod";

export const TabularCounterStateSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("steady"), formatted: z.string() }),
  z.object({ kind: z.literal("tick_up"), formatted: z.string(), deltaText: z.string() }),
  z.object({ kind: z.literal("tick_down"), formatted: z.string(), deltaText: z.string() }),
]);

export type TabularCounterState = z.infer<typeof TabularCounterStateSchema>;

export const DEFAULT_FORMAT = (n: number): string => Math.round(n).toLocaleString("en-US");
export const SETTLE_MS = 900;

export function deriveTransitionState(
  current: number,
  prior: number,
  format: (n: number) => string,
): TabularCounterState {
  const formatted = format(current);
  const delta = current - prior;
  if (delta > 0) return { kind: "tick_up", formatted, deltaText: \`+\${format(delta)}\` };
  if (delta < 0) return { kind: "tick_down", formatted, deltaText: format(delta) };
  return { kind: "steady", formatted };
}
`,
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("ui-pottery lint-atoms & gen-registry", () => {
  test("golden TabularCounter with Zod schemas passes ATOM-01..ATOM-11 and generates registry", () => {
    const { root, atomDir } = makeTempAtom("TabularCounter", goldenFiles());
    const violations = lintAtomDir(atomDir);
    expect(violations).toEqual([]);

    const md = generateRegistry(root);
    expect(md).toContain("### `TabularCounter` (`atom`)");
    expect(md).toContain("**Use when:** Displaying any live numeric readout");
    expect(md).toContain("**Props:** `{ value: number; previousValue?: number; format?: (n: number) => string; ariaLabel: string }`");
    expect(md).toContain("<TabularCounter value={readinessPoints}");
  });

  test("ATOM-01 catches missing exported Props interface/type", () => {
    const files = goldenFiles();
    files["index.tsx"] = files["index.tsx"].replace("export interface TabularCounterProps", "interface OtherProps").replace(": TabularCounterProps", ": OtherProps");
    const { atomDir } = makeTempAtom("TabularCounter", files);
    const rules = lintAtomDir(atomDir).map((v) => v.rule);
    expect(rules).toContain("ATOM-01");
  });

  test("ATOM-02 catches short useWhen", () => {
    const files = goldenFiles();
    files["index.tsx"] = files["index.tsx"].replace(
      `"Displaying any live numeric readout that changes in response to user action without layout shift."`,
      `"Use for numbers"`,
    );
    const { atomDir } = makeTempAtom("TabularCounter", files);
    const rules = lintAtomDir(atomDir).map((v) => v.rule);
    expect(rules).toContain("ATOM-02");
  });

  test("ATOM-03 catches helper function inside index.tsx", () => {
    const files = goldenFiles();
    files["index.tsx"] += `\nfunction helperFn() { return 1; }\n`;
    const { atomDir } = makeTempAtom("TabularCounter", files);
    const rules = lintAtomDir(atomDir).map((v) => v.rule);
    expect(rules).toContain("ATOM-03");
  });

  test("ATOM-04 catches deep ./views/SteadyView import in index.tsx", () => {
    const files = goldenFiles();
    files["index.tsx"] = files["index.tsx"].replace(`from "./views"`, `from "./views/SteadyView"`);
    const { atomDir } = makeTempAtom("TabularCounter", files);
    const rules = lintAtomDir(atomDir).map((v) => v.rule);
    expect(rules).toContain("ATOM-04");
  });

  test("ATOM-05 catches utils/ without barrel index", () => {
    const files = goldenFiles();
    delete files["utils/index.tsx"];
    files["utils/math.ts"] = `export const x = 1;\n`;
    const { atomDir } = makeTempAtom("TabularCounter", files);
    const rules = lintAtomDir(atomDir).map((v) => v.rule);
    expect(rules).toContain("ATOM-05");
  });

  test("ATOM-06 catches multiple boolean useState flags", () => {
    const files = goldenFiles();
    files["index.tsx"] = files["index.tsx"].replace(
      "const lastValueRef = useRef<number>(previousValue ?? value);",
      "const [isOpen, setIsOpen] = useState(false);\n  const [isLoading, setIsLoading] = useState(true);\n  const lastValueRef = useRef<number>(previousValue ?? value);",
    );
    const { atomDir } = makeTempAtom("TabularCounter", files);
    const rules = lintAtomDir(atomDir).map((v) => v.rule);
    expect(rules).toContain("ATOM-06");
  });

  test("ATOM-07 catches inline conditional JSX in index.tsx", () => {
    const files = goldenFiles();
    files["index.tsx"] = files["index.tsx"].replace(
      `return <SteadyView formatted={state.formatted} ariaLabel={ariaLabel} />;`,
      `return state.formatted ? <SteadyView formatted={state.formatted} ariaLabel={ariaLabel} /> : <span />;`,
    );
    const { atomDir } = makeTempAtom("TabularCounter", files);
    const rules = lintAtomDir(atomDir).map((v) => v.rule);
    expect(rules).toContain("ATOM-07");
  });

  test("ATOM-08 catches useState inside pure view", () => {
    const files = goldenFiles();
    files["views/SteadyView.tsx"] = `import { useState } from "react";
export function SteadyView({ formatted, ariaLabel }: { formatted: string; ariaLabel: string }) {
  const [x] = useState(0);
  return <span aria-label={ariaLabel}>{formatted}{x}</span>;
}
`;
    const { atomDir } = makeTempAtom("TabularCounter", files);
    const rules = lintAtomDir(atomDir).map((v) => v.rule);
    expect(rules).toContain("ATOM-08");
  });

  test("ATOM-09 catches className escape prop on atom", () => {
    const files = goldenFiles();
    files["index.tsx"] = files["index.tsx"].replace(
      "ariaLabel: string;\n}",
      "ariaLabel: string;\n  className?: string;\n}",
    );
    const { atomDir } = makeTempAtom("TabularCounter", files);
    const rules = lintAtomDir(atomDir).map((v) => v.rule);
    expect(rules).toContain("ATOM-09");
  });

  test("ATOM-10 catches comments inside atom folder", () => {
    const files = goldenFiles();
    files["index.tsx"] = `// stray comment\n` + files["index.tsx"];
    const { atomDir } = makeTempAtom("TabularCounter", files);
    const rules = lintAtomDir(atomDir).map((v) => v.rule);
    expect(rules).toContain("ATOM-10");
  });

  test("ATOM-11 catches missing PropsSchema and missing StateSchema", () => {
    const filesNoPropsSchema = goldenFiles();
    filesNoPropsSchema["index.tsx"] = filesNoPropsSchema["index.tsx"].replace(
      "export const TabularCounterPropsSchema",
      "const UnusedSchema",
    );
    const { atomDir: d1 } = makeTempAtom("TabularCounter", filesNoPropsSchema);
    expect(lintAtomDir(d1).map((v) => v.rule)).toContain("ATOM-11");

    const filesNoStateSchema = goldenFiles();
    filesNoStateSchema["utils/index.tsx"] = `export type TabularCounterState =
  | { kind: "steady"; formatted: string }
  | { kind: "tick_up"; formatted: string; deltaText: string }
  | { kind: "tick_down"; formatted: string; deltaText: string };
export const DEFAULT_FORMAT = (n: number): string => Math.round(n).toLocaleString("en-US");
export const SETTLE_MS = 900;
export function deriveTransitionState(current: number, prior: number, format: (n: number) => string): TabularCounterState {
  return { kind: "steady", formatted: format(current) };
}
`;
    const { atomDir: d2 } = makeTempAtom("TabularCounter", filesNoStateSchema);
    expect(lintAtomDir(d2).map((v) => v.rule)).toContain("ATOM-11");
  });

  test("gen-registry expands z.infer<typeof FooPropsSchema> into readable fields", () => {
    const files = goldenFiles();
    files["index.tsx"] = files["index.tsx"].replace(
      `export interface TabularCounterProps {
  value: number;
  previousValue?: number;
  format?: (n: number) => string;
  ariaLabel: string;
}`,
      `export type TabularCounterProps = z.infer<typeof TabularCounterPropsSchema>;`,
    ).replace("  format = DEFAULT_FORMAT,\n", "");
    const { root, atomDir } = makeTempAtom("TabularCounter", files);
    expect(lintAtomDir(atomDir)).toEqual([]);
    const md = generateRegistry(root);
    expect(md).toContain("- **Props:** `{ value: number; previousValue?: number; ariaLabel: string }`");
    expect(md).not.toContain("z.infer");
  });

  test("ATOM-12 catches hardcoded hex and functional CSS colors across index, views, and utils", () => {
    const colorCases = [
      { label: "hex3", literal: `"#fff"` },
      { label: "hex4", literal: `"#ffff"` },
      { label: "hex6", literal: `"#1a2b3c"` },
      { label: "hex8", literal: `"#1a2b3c80"` },
      { label: "tw-hex", literal: `"bg-[#ff00aa]"` },
      { label: "rgb", literal: `"rgb(10, 20, 30)"` },
      { label: "rgba", literal: `"rgba(10, 20, 30, 0.5)"` },
      { label: "hsl", literal: `"hsl(120, 50%, 50%)"` },
      { label: "hsla", literal: `"hsla(120, 50%, 50%, 0.4)"` },
      { label: "hwb", literal: `"hwb(90 10% 20%)"` },
      { label: "lab", literal: `"lab(50% 40 59.5)"` },
      { label: "lch", literal: `"lch(52.2% 72.2 50)"` },
      { label: "oklab", literal: `"oklab(59.69% 0.1007 0.1191)"` },
      { label: "oklch", literal: `"text-[oklch(0.65_0.2_25)]"` },
      { label: "color", literal: `"color(display-p3 1 0.5 0)"` },
      { label: "color-mix", literal: `"color-mix(in oklch, var(--bg-canvas) 80%, transparent)"` },
    ];

    for (const { literal } of colorCases) {
      const files = goldenFiles();
      files["views/SteadyView.tsx"] = `export function SteadyView({ formatted, ariaLabel }: { formatted: string; ariaLabel: string }) {
  const tone = ${literal};
  return <span aria-label={ariaLabel} className={tone}>{formatted}</span>;
}
`;
      const { atomDir } = makeTempAtom("TabularCounter", files);
      const rules = lintAtomDir(atomDir).map((v) => v.rule);
      expect(rules).toContain("ATOM-12");
    }

    const templateFiles = goldenFiles();
    templateFiles["utils/index.tsx"] += `\nexport const BAD_BG = \`bg-\${"x"}-[#abc]\`;\n`;
    const { atomDir: tplDir } = makeTempAtom("TabularCounter", templateFiles);
    expect(lintAtomDir(tplDir).map((v) => v.rule)).toContain("ATOM-12");

    const cleanFiles = goldenFiles();
    cleanFiles["views/SteadyView.tsx"] = `export function SteadyView({ formatted, ariaLabel }: { formatted: string; ariaLabel: string }) {
  return <span aria-label={ariaLabel} className="tabular-nums bg-[var(--bg-card)] text-primary">{formatted}</span>;
}
`;
    const { atomDir: cleanDir } = makeTempAtom("TabularCounter", cleanFiles);
    expect(lintAtomDir(cleanDir)).toEqual([]);
  });

  test("generateTokensMarkdown parses :root and @theme CSS custom properties into grouped markdown", () => {
    const css = `
/* ignored comment --fake-token: #000; */
:root {
  --bg-canvas: #faf8f5;
  --text-primary: oklch(0.25 0.02 60);
  --font-sans: "Inter", system-ui,
    sans-serif;
  --ease-spring: cubic-bezier(0.22, 1, 0.36, 1);
  --radius-card: 0.75rem;
  --z-popover: 50;
  --custom-flag: 1;
}

@theme inline {
  --color-background: var(--bg-canvas);
  --duration-fast: 150ms;
}
`;
    const md = generateTokensMarkdown(css, "src/index.css");
    expect(md).toContain("# Design Tokens");
    expect(md).toContain("from `src/index.css`");
    expect(md).toContain("## Colors & Surfaces");
    expect(md).toContain("- `--bg-canvas`: `#faf8f5`");
    expect(md).toContain("- `--text-primary`: `oklch(0.25 0.02 60)`");
    expect(md).toContain("- `--color-background`: `var(--bg-canvas)`");
    expect(md).toContain("## Typography");
    expect(md).toContain('- `--font-sans`: `"Inter", system-ui, sans-serif`');
    expect(md).toContain("## Motion & Easing");
    expect(md).toContain("- `--ease-spring`: `cubic-bezier(0.22, 1, 0.36, 1)`");
    expect(md).toContain("- `--duration-fast`: `150ms`");
    expect(md).toContain("## Spacing & Radius");
    expect(md).toContain("- `--radius-card`: `0.75rem`");
    expect(md).toContain("- `--z-popover`: `50`");
    expect(md).toContain("## Other");
    expect(md).toContain("- `--custom-flag`: `1`");
    expect(md).not.toContain("--fake-token");
  });

  test("ATOM-13 catches ad-hoc animate-[...] keyframes", () => {
    const files = goldenFiles();
    files["views/TickDownView.tsx"] = `export function TickDownView({ formatted, deltaText, ariaLabel }: { formatted: string; deltaText: string; ariaLabel: string }) {
  return <span aria-label={ariaLabel} className="animate-[vn-shake_200ms_ease-out]">{formatted}{deltaText}</span>;
}
`;
    const { atomDir } = makeTempAtom("TabularCounter", files);
    const rules = lintAtomDir(atomDir).map((v) => v.rule);
    expect(rules).toContain("ATOM-13");
  });

  test("gen-registry expands z.union, z.custom<T>, and local Schema references", () => {
    const files = goldenFiles();
    files["utils/index.tsx"] = `${files["utils/index.tsx"]}
export const CueItemSchema = z.object({ id: z.string(), label: z.string() });
`;
    files["index.tsx"] = files["index.tsx"]
      .replace(
        `export const TabularCounterPropsSchema = z.object({
  value: z.number(),
  previousValue: z.number().optional(),
  ariaLabel: z.string(),
});`,
        `import { CueItemSchema } from "./utils";
export const TabularCounterPropsSchema = z.object({
  triggerKey: z.union([z.number(), z.string()]),
  items: z.array(CueItemSchema),
  onSelect: z.custom<() => void>((val) => typeof val === "function"),
});`,
      )
      .replace(
        `export interface TabularCounterProps {
  value: number;
  previousValue?: number;
  format?: (n: number) => string;
  ariaLabel: string;
}`,
        `export type TabularCounterProps = z.infer<typeof TabularCounterPropsSchema>;`,
      );
    const { root } = makeTempAtom("TabularCounter", files);
    const md = generateRegistry(root);
    expect(md).toContain("triggerKey: number | string");
    expect(md).toContain("items: { id: string; label: string }[]");
    expect(md).toContain("onSelect: () => void");
    expect(md).not.toContain("z.union");
    expect(md).not.toContain("z.custom");
    expect(md).not.toContain("CueItemSchema");
  });
});

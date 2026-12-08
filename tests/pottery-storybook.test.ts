import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  discoverStories,
  formatInspectionReport,
  formatStoriesIndex,
  inspectComponentStories,
  scaffoldStoryContent,
  scaffoldStoryFile,
  toKebabCase,
} from "../scripts/pottery-storybook";

const tempDirs: string[] = [];

function makeTempRoot(components: Record<string, Record<string, string>>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ui-pottery-sb-test-"));
  tempDirs.push(root);
  for (const [compName, files] of Object.entries(components)) {
    const compDir = path.join(root, compName);
    for (const [rel, content] of Object.entries(files)) {
      const full = path.join(compDir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, "utf8");
    }
  }
  return root;
}

function sampleTabularCounterIndex(): string {
  return `import { z } from "zod";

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
  useWhen: "Displaying live numeric readouts without layout shift.",
  avoidWhen: "Static reference numbers inside prose.",
  example: '<TabularCounter value={42} ariaLabel="Readiness Bank" />',
} as const;

export function TabularCounter(props: TabularCounterProps) {
  return <span>{props.value}</span>;
}
`;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("pottery-storybook", () => {
  test("toKebabCase converts PascalCase and camelCase cleanly", () => {
    expect(toKebabCase("TabularCounter")).toBe("tabular-counter");
    expect(toKebabCase("TickUpDelta")).toBe("tick-up-delta");
    expect(toKebabCase("Default")).toBe("default");
  });

  test("discoverStories finds component folders, CSF3 exports, and preview URLs", () => {
    const root = makeTempRoot({
      TabularCounter: {
        "index.tsx": sampleTabularCounterIndex(),
        "TabularCounter.stories.tsx": `import type { Meta, StoryObj } from "@storybook/react";
import { TabularCounter } from "./index";

const meta = {
  title: "Atoms/TabularCounter",
  component: TabularCounter,
} satisfies Meta<typeof TabularCounter>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { value: 42, ariaLabel: "Points" },
};

export const TickUp: Story = {
  args: { value: 50, previousValue: 42, ariaLabel: "Points" },
};

export const __namedExportsOrder = ["Default", "TickUp"];
`,
      },
      EmptyBadge: {
        "index.tsx": `export const componentMeta = { name: "EmptyBadge", tier: "atom" } as const;\nexport function EmptyBadge() { return <span />; }\n`,
      },
    });

    const discovered = discoverStories(root);
    expect(discovered).toHaveLength(2);

    const empty = discovered[0];
    expect(empty.componentName).toBe("EmptyBadge");
    expect(empty.storyFile).toBeNull();
    expect(empty.stories).toEqual([]);

    const counter = discovered[1];
    expect(counter.componentName).toBe("TabularCounter");
    expect(counter.title).toBe("Atoms/TabularCounter");
    expect(counter.storyFile).toBe(path.join(root, "TabularCounter", "TabularCounter.stories.tsx"));
    expect(counter.stories).toEqual([
      {
        name: "Default",
        previewUrl: "http://localhost:6006/?path=/story/tabular-counter-default",
      },
      {
        name: "TickUp",
        previewUrl: "http://localhost:6006/?path=/story/tabular-counter-tick-up",
      },
    ]);

    const formatted = formatStoriesIndex(discovered);
    expect(formatted).toContain("TabularCounter (TabularCounter.stories.tsx)");
    expect(formatted).toContain("http://localhost:6006/?path=/story/tabular-counter-tick-up");
    expect(formatted).toContain("EmptyBadge (no story file)");
  });

  test("discoverStories returns empty array for missing root", () => {
    expect(discoverStories(path.join(os.tmpdir(), "nonexistent-pottery-dir-12345"))).toEqual([]);
  });

  test("scaffoldStoryContent generates CSF3 story from interface Props and componentMeta", () => {
    const root = makeTempRoot({
      TabularCounter: {
        "index.tsx": sampleTabularCounterIndex(),
      },
    });
    const compDir = path.join(root, "TabularCounter");
    const content = scaffoldStoryContent(compDir);

    expect(content).toContain(`import type { Meta, StoryObj } from "@storybook/react";`);
    expect(content).toContain(`import { TabularCounter } from "./index";`);
    expect(content).toContain(`title: "Atoms/TabularCounter"`);
    expect(content).toContain(`satisfies Meta<typeof TabularCounter>`);
    expect(content).toContain(`type Story = StoryObj<typeof meta>;`);
    expect(content).toContain(`export const Default: Story = {`);
    expect(content).toContain(`value: 42,`);
    expect(content).toContain(`previousValue: 36,`);
    expect(content).toContain(`ariaLabel: "TabularCounter",`);
    expect(content).not.toContain("format:");
  });

  test("scaffoldStoryContent expands z.infer<typeof PropsSchema> including enums and arrays", () => {
    const root = makeTempRoot({
      DosePill: {
        "index.tsx": `import { z } from "zod";

export const DosePillPropsSchema = z.object({
  dose: z.string(),
  severity: z.enum(["low", "high"]),
  locked: z.boolean(),
  tags: z.array(z.string()),
  onSelect: z.function().optional(),
});

export type DosePillProps = z.infer<typeof DosePillPropsSchema>;

export const componentMeta = {
  name: "DosePill",
  tier: "molecule",
  useWhen: "Showing a medication dose badge.",
  avoidWhen: "Full dosage tables.",
  example: '<DosePill dose="5 mg" severity="low" locked={false} tags={[]} />',
} as const;

export function DosePill(_props: DosePillProps) {
  return <span />;
}
`,
      },
    });

    const content = scaffoldStoryContent(path.join(root, "DosePill"));
    expect(content).toContain(`title: "Molecules/DosePill"`);
    expect(content).toContain(`dose: "Sample dose",`);
    expect(content).toContain(`severity: "low",`);
    expect(content).toContain(`locked: false,`);
    expect(content).toContain(`tags: [],`);
    expect(content).not.toContain("onSelect:");
  });

  test("scaffoldStoryFile respects --force and refuses to overwrite existing story by default", () => {
    const root = makeTempRoot({
      TabularCounter: {
        "index.tsx": sampleTabularCounterIndex(),
      },
    });
    const compDir = path.join(root, "TabularCounter");

    const first = scaffoldStoryFile(compDir);
    expect(first.written).toBe(true);
    expect(fs.existsSync(first.filePath)).toBe(true);

    fs.writeFileSync(first.filePath, "// custom story\n", "utf8");
    const second = scaffoldStoryFile(compDir);
    expect(second.written).toBe(false);
    expect(fs.readFileSync(first.filePath, "utf8")).toBe("// custom story\n");

    const forced = scaffoldStoryFile(compDir, { force: true });
    expect(forced.written).toBe(true);
    expect(fs.readFileSync(first.filePath, "utf8")).toContain("export const Default: Story");
  });

  test("inspectComponentStories returns metadata, props, stories, and server status", async () => {
    const root = makeTempRoot({
      TabularCounter: {
        "index.tsx": sampleTabularCounterIndex(),
        "TabularCounter.stories.tsx": `import type { Meta, StoryObj } from "@storybook/react";
import { TabularCounter } from "./index";

const meta = { title: "Atoms/TabularCounter", component: TabularCounter } satisfies Meta<typeof TabularCounter>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = { args: { value: 42, ariaLabel: "Readiness" } };
`,
      },
    });
    const compDir = path.join(root, "TabularCounter");

    const running = await inspectComponentStories(compDir, {
      checkServer: async () => true,
    });
    expect(running.name).toBe("TabularCounter");
    expect(running.tier).toBe("atom");
    expect(running.useWhen).toContain("live numeric readouts");
    expect(running.propsSignature).toContain("value: number");
    expect(running.stories).toEqual([
      {
        name: "Default",
        previewUrl: "http://localhost:6006/?path=/story/tabular-counter-default",
      },
    ]);
    expect(running.storybookRunning).toBe(true);
    expect(formatInspectionReport(running)).toContain("Storybook server: running at http://localhost:6006");

    const stopped = await inspectComponentStories(compDir, {
      checkServer: async () => false,
    });
    expect(stopped.storybookRunning).toBe(false);
    const stoppedText = formatInspectionReport(stopped);
    expect(stoppedText).toContain("not responding at http://localhost:6006");
    expect(stoppedText).toContain("bunx storybook dev -p 6006");
  });
});

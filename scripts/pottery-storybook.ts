import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

export interface StoryEntry {
  name: string;
  previewUrl: string;
}

export interface DiscoveredComponentStories {
  componentName: string;
  componentDir: string;
  storyFile: string | null;
  title: string | null;
  stories: StoryEntry[];
}

export interface ComponentInspection {
  name: string;
  tier: string;
  useWhen: string;
  avoidWhen: string;
  example: string;
  propsSignature: string;
  storyFile: string | null;
  stories: StoryEntry[];
  storybookRunning: boolean;
  storybookUrl: string;
}

interface ParsedProp {
  name: string;
  typeText: string;
  optional: boolean;
}

interface ParsedComponentMeta {
  name: string;
  tier: string;
  useWhen: string;
  avoidWhen: string;
  example: string;
  propsSignature: string;
  props: ParsedProp[];
}

const DEFAULT_STORYBOOK_URL = "http://localhost:6006";

export function toKebabCase(input: string): string {
  return input
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

export function buildPreviewUrl(
  componentName: string,
  storyName: string,
  baseUrl = DEFAULT_STORYBOOK_URL,
): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  return `${cleanBase}/?path=/story/${toKebabCase(componentName)}-${toKebabCase(storyName)}`;
}

function parseSourceFile(filePath: string, content: string): ts.SourceFile {
  const kind = filePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, kind);
}

function unwrapAsConst(expr: ts.Expression): ts.Expression {
  if (ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr)) {
    return unwrapAsConst(expr.expression);
  }
  return expr;
}

function readStringLiteral(node: ts.Expression): string | undefined {
  const unwrapped = unwrapAsConst(node);
  if (ts.isStringLiteral(unwrapped) || ts.isNoSubstitutionTemplateLiteral(unwrapped)) {
    return unwrapped.text;
  }
  return undefined;
}

function formatPropsMembers(members: readonly ts.TypeElement[], sf: ts.SourceFile): string {
  const parts = members.map((m) =>
    m.getText(sf).replace(/\s+/g, " ").replace(/;$/, "").trim(),
  );
  return `{ ${parts.join("; ")} }`;
}

function extractPropsFromTypeMembers(
  members: readonly ts.TypeElement[],
  sf: ts.SourceFile,
): ParsedProp[] {
  const props: ParsedProp[] = [];
  for (const m of members) {
    if (!ts.isPropertySignature(m) || !m.name) continue;
    const name = ts.isIdentifier(m.name)
      ? m.name.text
      : m.name.getText(sf).replace(/^["']|["']$/g, "");
    const typeText = m.type ? m.type.getText(sf).replace(/\s+/g, " ").trim() : "unknown";
    props.push({
      name,
      typeText,
      optional: Boolean(m.questionToken),
    });
  }
  return props;
}

function findSchemaInitializer(
  sources: ts.SourceFile[],
  schemaName: string,
): { sf: ts.SourceFile; init: ts.Expression } | undefined {
  for (const sf of sources) {
    for (const stmt of sf.statements) {
      if (!ts.isVariableStatement(stmt)) continue;
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.name.text === schemaName && decl.initializer) {
          return { sf, init: unwrapAsConst(decl.initializer) };
        }
      }
    }
  }
  return undefined;
}

function zodExprToTsType(
  expr: ts.Expression,
  sf: ts.SourceFile,
  allSources: ts.SourceFile[],
  seen = new Set<string>(),
): { typeText: string; optional: boolean } {
  let optional = false;
  let cur: ts.Expression = unwrapAsConst(expr);

  if (ts.isIdentifier(cur) && !seen.has(cur.text)) {
    const resolved = findSchemaInitializer(allSources, cur.text);
    if (resolved) {
      const nextSeen = new Set(seen);
      nextSeen.add(cur.text);
      return zodExprToTsType(resolved.init, resolved.sf, allSources, nextSeen);
    }
  }

  while (ts.isCallExpression(cur) && ts.isPropertyAccessExpression(cur.expression)) {
    const method = cur.expression.name.text;
    const base = cur.expression.expression;
    if (method === "optional" || method === "nullish") {
      optional = true;
      cur = base;
      continue;
    }
    if (
      method === "default" ||
      method === "describe" ||
      method === "readonly" ||
      method === "min" ||
      method === "max" ||
      method === "int" ||
      method === "nonempty"
    ) {
      cur = base;
      continue;
    }
    if (method === "nullable") {
      const inner = zodExprToTsType(base, sf, allSources, seen);
      return { typeText: `${inner.typeText} | null`, optional: optional || inner.optional };
    }
    if (ts.isIdentifier(base) && base.text === "z") {
      if (method === "string") return { typeText: "string", optional };
      if (method === "number") return { typeText: "number", optional };
      if (method === "boolean") return { typeText: "boolean", optional };
      if (method === "bigint") return { typeText: "bigint", optional };
      if (method === "date") return { typeText: "Date", optional };
      if (method === "any") return { typeText: "any", optional };
      if (method === "unknown") return { typeText: "unknown", optional };
      if (method === "void" || method === "undefined") return { typeText: "undefined", optional };
      if (method === "literal" && cur.arguments[0]) {
        return { typeText: cur.arguments[0].getText(sf), optional };
      }
      if (method === "enum" && cur.arguments[0] && ts.isArrayLiteralExpression(cur.arguments[0])) {
        const elems = cur.arguments[0].elements.map((e) => e.getText(sf));
        return { typeText: elems.join(" | "), optional };
      }
      if (method === "union" && cur.arguments[0] && ts.isArrayLiteralExpression(cur.arguments[0])) {
        const elems = cur.arguments[0].elements.map(
          (e) => zodExprToTsType(e, sf, allSources, seen).typeText,
        );
        return { typeText: elems.join(" | "), optional };
      }
      if (method === "object" && cur.arguments[0] && ts.isObjectLiteralExpression(cur.arguments[0])) {
        const parts: string[] = [];
        for (const prop of cur.arguments[0].properties) {
          if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue;
          const key = prop.name.text;
          const { typeText, optional: propOpt } = zodExprToTsType(
            prop.initializer,
            sf,
            allSources,
            seen,
          );
          parts.push(`${key}${propOpt ? "?" : ""}: ${typeText}`);
        }
        return { typeText: `{ ${parts.join("; ")} }`, optional };
      }
      if (method === "array" && cur.arguments[0]) {
        const inner = zodExprToTsType(cur.arguments[0], sf, allSources, seen);
        const needsParens = inner.typeText.includes("|") && !inner.typeText.startsWith("{");
        return {
          typeText: needsParens ? `(${inner.typeText})[]` : `${inner.typeText}[]`,
          optional,
        };
      }
      if (method === "custom") {
        const typeArg = cur.typeArguments?.[0];
        if (typeArg) {
          return { typeText: typeArg.getText(sf).replace(/\s+/g, " ").trim(), optional };
        }
        return { typeText: "unknown", optional };
      }
      if (method === "function") {
        return { typeText: "(...args: unknown[]) => unknown", optional };
      }
    }
    if (ts.isCallExpression(base)) {
      cur = base;
      continue;
    }
    break;
  }

  return { typeText: expr.getText(sf).replace(/\s+/g, " ").trim(), optional };
}

function extractPropsFromZodSchema(
  sf: ts.SourceFile,
  schemaName: string,
  allSources: ts.SourceFile[],
): { signature: string; props: ParsedProp[] } | undefined {
  const found = findSchemaInitializer([sf, ...allSources], schemaName);
  if (!found) return undefined;
  const { sf: schemaSf, init } = found;
  if (
    ts.isCallExpression(init) &&
    ts.isPropertyAccessExpression(init.expression) &&
    ts.isIdentifier(init.expression.expression) &&
    init.expression.expression.text === "z" &&
    init.expression.name.text === "object" &&
    init.arguments[0] &&
    ts.isObjectLiteralExpression(init.arguments[0])
  ) {
    const parts: string[] = [];
    const props: ParsedProp[] = [];
    for (const prop of init.arguments[0].properties) {
      if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue;
      const key = prop.name.text;
      const { typeText, optional } = zodExprToTsType(prop.initializer, schemaSf, allSources);
      parts.push(`${key}${optional ? "?" : ""}: ${typeText}`);
      props.push({ name: key, typeText, optional });
    }
    return { signature: `{ ${parts.join("; ")} }`, props };
  }
  return undefined;
}

function isZodInferAlias(typeNode: ts.TypeNode, schemaName: string, sf: ts.SourceFile): boolean {
  const raw = typeNode.getText(sf).replace(/\s+/g, " ").trim();
  return raw === `z.infer<typeof ${schemaName}>` || raw === `z.input<typeof ${schemaName}>`;
}

function parseComponentMetadata(componentDir: string): ParsedComponentMeta {
  const indexPath = path.join(componentDir, "index.tsx");
  const componentName = path.basename(componentDir);
  if (!fs.existsSync(indexPath)) {
    throw new Error(`Missing component entry file: ${indexPath}`);
  }

  const text = fs.readFileSync(indexPath, "utf8");
  const sf = parseSourceFile(indexPath, text);
  const allSources: ts.SourceFile[] = [sf];
  for (const relUtils of ["utils/index.tsx", "utils/index.ts"]) {
    const uPath = path.join(componentDir, relUtils);
    if (fs.existsSync(uPath)) {
      allSources.push(parseSourceFile(uPath, fs.readFileSync(uPath, "utf8")));
    }
  }

  const propsName = `${componentName}Props`;
  const propsSchemaName = `${componentName}PropsSchema`;

  let name = componentName;
  let tier = "atom";
  let useWhen = "";
  let avoidWhen = "";
  let example = "";
  let propsSignature = "{}";
  let props: ParsedProp[] = [];
  let foundExplicitProps = false;

  for (const stmt of sf.statements) {
    if (ts.isInterfaceDeclaration(stmt) && stmt.name.text === propsName) {
      foundExplicitProps = true;
      propsSignature = formatPropsMembers(stmt.members, sf);
      props = extractPropsFromTypeMembers(stmt.members, sf);
    } else if (ts.isTypeAliasDeclaration(stmt) && stmt.name.text === propsName) {
      foundExplicitProps = true;
      if (ts.isTypeLiteralNode(stmt.type)) {
        propsSignature = formatPropsMembers(stmt.type.members, sf);
        props = extractPropsFromTypeMembers(stmt.type.members, sf);
      } else if (isZodInferAlias(stmt.type, propsSchemaName, sf)) {
        const extracted = extractPropsFromZodSchema(sf, propsSchemaName, allSources);
        if (extracted) {
          propsSignature = extracted.signature;
          props = extracted.props;
        } else {
          propsSignature = stmt.type.getText(sf).replace(/\s+/g, " ").trim();
        }
      } else {
        propsSignature = stmt.type.getText(sf).replace(/\s+/g, " ").trim();
      }
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name) || decl.name.text !== "componentMeta" || !decl.initializer) {
          continue;
        }
        const init = unwrapAsConst(decl.initializer);
        if (!ts.isObjectLiteralExpression(init)) continue;
        for (const prop of init.properties) {
          if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue;
          const val = readStringLiteral(prop.initializer);
          if (val === undefined) continue;
          if (prop.name.text === "name") name = val;
          if (prop.name.text === "tier") tier = val;
          if (prop.name.text === "useWhen") useWhen = val;
          if (prop.name.text === "avoidWhen") avoidWhen = val;
          if (prop.name.text === "example") example = val;
        }
      }
    }
  }

  if (!foundExplicitProps) {
    const extracted = extractPropsFromZodSchema(sf, propsSchemaName, allSources);
    if (extracted) {
      propsSignature = extracted.signature;
      props = extracted.props;
    }
  }

  return { name, tier, useWhen, avoidWhen, example, propsSignature, props };
}

function defaultLiteralForProp(prop: ParsedProp, componentName: string): string | undefined {
  const t = prop.typeText.trim();
  const lowerName = prop.name.toLowerCase();

  if (t === "string") {
    if (lowerName.includes("arialabel") || lowerName === "label" || lowerName === "title") {
      return JSON.stringify(componentName);
    }
    return JSON.stringify(`Sample ${prop.name}`);
  }
  if (t === "number" || t === "bigint") {
    if (lowerName === "value" || lowerName === "count" || lowerName === "score") return "42";
    if (lowerName === "previousvalue") return "36";
    return "0";
  }
  if (t === "boolean") {
    return "false";
  }
  if (t === "Date") {
    return `new Date("2026-01-01T00:00:00.000Z")`;
  }
  if (t.endsWith("[]")) {
    return "[]";
  }
  if (t.includes("=>")) {
    return "() => {}";
  }
  if (t === "ReactNode" || t === "React.ReactNode") {
    return JSON.stringify(`Sample ${componentName}`);
  }
  if (t.includes("|")) {
    const first = t
      .split("|")
      .map((part) => part.trim())
      .find((part) => part !== "undefined" && part !== "null");
    if (!first) return undefined;
    if (/^["'].*["']$/.test(first) || /^\d+$/.test(first) || first === "true" || first === "false") {
      return first;
    }
    return defaultLiteralForProp({ ...prop, typeText: first }, componentName);
  }
  if (/^["'].*["']$/.test(t)) {
    return t;
  }
  if (t.startsWith("{") && t.endsWith("}")) {
    return "{}";
  }
  return undefined;
}

function tierToStorySection(tier: string): string {
  const normalized = tier.trim().toLowerCase();
  if (normalized === "atom") return "Atoms";
  if (normalized === "molecule") return "Molecules";
  if (normalized === "organism") return "Organisms";
  return normalized ? normalized[0].toUpperCase() + normalized.slice(1) : "Components";
}

export function scaffoldStoryContent(
  componentDir: string,
  options: { titlePrefix?: string } = {},
): string {
  const meta = parseComponentMetadata(componentDir);
  const section = options.titlePrefix ?? tierToStorySection(meta.tier);
  const title = `${section}/${meta.name}`;

  const argLines: string[] = [];
  for (const prop of meta.props) {
    if (prop.optional && prop.typeText.includes("=>")) continue;
    const val = defaultLiteralForProp(prop, meta.name);
    if (val === undefined) continue;
    if (prop.optional && prop.name !== "previousValue") continue;
    argLines.push(`    ${prop.name}: ${val},`);
  }

  const argsBlock =
    argLines.length > 0
      ? ["  args: {", ...argLines, "  },"].join("\n")
      : "  args: {},";

  return [
    `import type { Meta, StoryObj } from "@storybook/react";`,
    `import { ${meta.name} } from "./index";`,
    ``,
    `const meta = {`,
    `  title: ${JSON.stringify(title)},`,
    `  component: ${meta.name},`,
    `  tags: ["autodocs"],`,
    `} satisfies Meta<typeof ${meta.name}>;`,
    ``,
    `export default meta;`,
    `type Story = StoryObj<typeof meta>;`,
    ``,
    `export const Default: Story = {`,
    argsBlock,
    `};`,
    ``,
  ].join("\n");
}

export function scaffoldStoryFile(
  componentDir: string,
  options: { force?: boolean; titlePrefix?: string } = {},
): { written: boolean; filePath: string; content: string } {
  const componentName = path.basename(componentDir);
  const filePath = path.join(componentDir, `${componentName}.stories.tsx`);
  if (fs.existsSync(filePath) && !options.force) {
    return { written: false, filePath, content: fs.readFileSync(filePath, "utf8") };
  }
  const content = scaffoldStoryContent(componentDir, options);
  fs.writeFileSync(filePath, content, "utf8");
  return { written: true, filePath, content };
}

function findStoryFile(componentDir: string): string | null {
  if (!fs.existsSync(componentDir)) return null;
  const entries = fs.readdirSync(componentDir, { withFileTypes: true });
  const preferred = entries.find(
    (e) => e.isFile() && /\.stories\.tsx?$/.test(e.name),
  );
  return preferred ? path.join(componentDir, preferred.name) : null;
}

function parseCsf3Stories(
  storyFilePath: string,
  componentName: string,
  baseUrl: string,
): { title: string | null; stories: StoryEntry[] } {
  const content = fs.readFileSync(storyFilePath, "utf8");
  const sf = parseSourceFile(storyFilePath, content);

  let title: string | null = null;
  const storyNames: string[] = [];

  for (const stmt of sf.statements) {
    if (ts.isVariableStatement(stmt)) {
      const isExported = Boolean(
        stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
      );
      for (const decl of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name)) continue;
        const id = decl.name.text;
        if (id === "meta" && decl.initializer) {
          const init = unwrapAsConst(decl.initializer);
          if (ts.isObjectLiteralExpression(init)) {
            for (const prop of init.properties) {
              if (
                ts.isPropertyAssignment(prop) &&
                ts.isIdentifier(prop.name) &&
                prop.name.text === "title"
              ) {
                title = readStringLiteral(prop.initializer) ?? null;
              }
            }
          }
          continue;
        }
        if (isExported && !id.startsWith("__")) {
          storyNames.push(id);
        }
      }
    } else if (ts.isExportDeclaration(stmt) && stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
      for (const spec of stmt.exportClause.elements) {
        const exportedName = spec.name.text;
        if (exportedName !== "default" && exportedName !== "meta" && !exportedName.startsWith("__")) {
          storyNames.push(exportedName);
        }
      }
    } else if (
      ts.isExportAssignment(stmt) &&
      !stmt.isExportEquals &&
      ts.isObjectLiteralExpression(unwrapAsConst(stmt.expression))
    ) {
      const init = unwrapAsConst(stmt.expression) as ts.ObjectLiteralExpression;
      for (const prop of init.properties) {
        if (
          ts.isPropertyAssignment(prop) &&
          ts.isIdentifier(prop.name) &&
          prop.name.text === "title"
        ) {
          title = readStringLiteral(prop.initializer) ?? null;
        }
      }
    }
  }

  return {
    title,
    stories: storyNames.map((name) => ({
      name,
      previewUrl: buildPreviewUrl(componentName, name, baseUrl),
    })),
  };
}

export function discoverStories(
  rootDir: string,
  options: { storybookUrl?: string } = {},
): DiscoveredComponentStories[] {
  const baseUrl = options.storybookUrl ?? DEFAULT_STORYBOOK_URL;
  if (!fs.existsSync(rootDir)) return [];

  const results: DiscoveredComponentStories[] = [];
  const entries = fs
    .readdirSync(rootDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    const componentDir = path.join(rootDir, entry.name);
    const hasIndex = fs.existsSync(path.join(componentDir, "index.tsx"));
    const storyFile = findStoryFile(componentDir);
    if (!hasIndex && !storyFile) continue;

    if (!storyFile) {
      results.push({
        componentName: entry.name,
        componentDir,
        storyFile: null,
        title: null,
        stories: [],
      });
      continue;
    }

    const parsed = parseCsf3Stories(storyFile, entry.name, baseUrl);
    results.push({
      componentName: entry.name,
      componentDir,
      storyFile,
      title: parsed.title,
      stories: parsed.stories,
    });
  }

  return results;
}

async function defaultCheckServer(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: "HEAD",
      signal: AbortSignal.timeout(800),
    });
    return res.ok || res.status < 500;
  } catch {
    return false;
  }
}

export async function inspectComponentStories(
  componentDir: string,
  options: {
    storybookUrl?: string;
    checkServer?: (url: string) => Promise<boolean>;
  } = {},
): Promise<ComponentInspection> {
  const storybookUrl = options.storybookUrl ?? DEFAULT_STORYBOOK_URL;
  const checkServer = options.checkServer ?? defaultCheckServer;
  const meta = parseComponentMetadata(componentDir);
  const storyFile = findStoryFile(componentDir);
  const parsed = storyFile
    ? parseCsf3Stories(storyFile, meta.name, storybookUrl)
    : { title: null, stories: [] };
  const storybookRunning = await checkServer(storybookUrl);

  return {
    name: meta.name,
    tier: meta.tier,
    useWhen: meta.useWhen,
    avoidWhen: meta.avoidWhen,
    example: meta.example,
    propsSignature: meta.propsSignature,
    storyFile,
    stories: parsed.stories,
    storybookRunning,
    storybookUrl,
  };
}

export function formatStoriesIndex(items: DiscoveredComponentStories[]): string {
  if (items.length === 0) {
    return "No component folders or stories found.";
  }

  const lines: string[] = [];
  for (const item of items) {
    lines.push(`${item.componentName}${item.storyFile ? ` (${path.basename(item.storyFile)})` : " (no story file)"}`);
    if (item.stories.length === 0) {
      lines.push("  - (no exported CSF3 stories)");
      continue;
    }
    for (const story of item.stories) {
      lines.push(`  - ${story.name}: ${story.previewUrl}`);
    }
  }
  return lines.join("\n");
}

export function formatInspectionReport(info: ComponentInspection): string {
  const lines: string[] = [
    `Component: ${info.name} (${info.tier})`,
    `Use when: ${info.useWhen || "(unset)"}`,
    `Avoid when: ${info.avoidWhen || "(unset)"}`,
    `Props: ${info.propsSignature}`,
    `Story file: ${info.storyFile ?? "(none — run scaffold to create)"}`,
  ];

  if (info.stories.length === 0) {
    lines.push("Stories: (none)");
  } else {
    lines.push("Stories:");
    for (const s of info.stories) {
      lines.push(`  - ${s.name}: ${s.previewUrl}`);
    }
  }

  if (info.storybookRunning) {
    lines.push(`Storybook server: running at ${info.storybookUrl}`);
  } else {
    lines.push(
      `Storybook server: not responding at ${info.storybookUrl}. Start it with: bunx storybook dev -p 6006`,
    );
  }

  return lines.join("\n");
}

function parseCliArgs(args: string[]): {
  command: string | undefined;
  componentName: string | undefined;
  rootDir: string;
  force: boolean;
} {
  let command: string | undefined;
  let componentName: string | undefined;
  let rootDir = path.resolve(process.cwd(), "src/components/atoms");
  let force = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--root" && args[i + 1]) {
      rootDir = path.resolve(process.cwd(), args[++i]);
    } else if (arg === "--force") {
      force = true;
    } else if (!arg.startsWith("-")) {
      if (!command) command = arg;
      else if (!componentName) componentName = arg;
    }
  }

  return { command, componentName, rootDir, force };
}

if (import.meta.main) {
  const { command, componentName, rootDir, force } = parseCliArgs(process.argv.slice(2));

  if (command === "index") {
    const items = discoverStories(rootDir);
    console.log(formatStoriesIndex(items));
    process.exit(0);
  }

  if (command === "scaffold") {
    if (!componentName) {
      console.error("Usage: pottery-storybook scaffold <ComponentName> [--root <dir>] [--force]");
      process.exit(1);
    }
    const componentDir = path.join(rootDir, componentName);
    const result = scaffoldStoryFile(componentDir, { force });
    if (!result.written) {
      console.error(
        `[pottery:storybook] Story already exists at ${result.filePath}. Pass --force to overwrite.`,
      );
      process.exit(1);
    }
    console.log(`[pottery:storybook] Wrote ${result.filePath}`);
    process.exit(0);
  }

  if (command === "inspect") {
    if (!componentName) {
      console.error("Usage: pottery-storybook inspect <ComponentName> [--root <dir>]");
      process.exit(1);
    }
    const componentDir = path.join(rootDir, componentName);
    const report = await inspectComponentStories(componentDir);
    console.log(formatInspectionReport(report));
    process.exit(0);
  }

  if (command === "test") {
    const targets: string[] = [];
    if (componentName) {
      const componentDir = path.join(rootDir, componentName);
      if (!fs.existsSync(componentDir)) {
        console.error(`[pottery:storybook] Component directory not found: ${componentDir}`);
        process.exit(1);
      }
      const candidates = fs
        .readdirSync(componentDir)
        .filter((f) => /\.(test|spec|stories)\.tsx?$/.test(f))
        .map((f) => path.join(componentDir, f));
      targets.push(...(candidates.length > 0 ? candidates : [componentDir]));
    }
    const proc = Bun.spawnSync(["bunx", "vitest", "run", ...targets], {
      stdio: ["inherit", "inherit", "inherit"],
    });
    process.exit(proc.exitCode ?? 1);
  }

  console.error(
    "Usage: pottery-storybook <index|scaffold|inspect|test> [ComponentName] [--root <dir>] [--force]",
  );
  process.exit(1);
}

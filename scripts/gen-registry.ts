import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

export interface RegistryEntry {
  name: string;
  tier: string;
  useWhen: string;
  avoidWhen: string;
  example: string;
  propsSignature: string;
}

const TIER_ORDER: Record<string, number> = {
  atom: 0,
  molecule: 1,
  organism: 2,
};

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
  const parts = members.map((m) => {
    const raw = m.getText(sf).replace(/\s+/g, " ").replace(/;$/, "").trim();
    return raw;
  });
  return `{ ${parts.join("; ")} }`;
}

function parseSourceFile(filePath: string, content: string): ts.SourceFile {
  const kind = filePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, kind);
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
        const elems = cur.arguments[0].elements.map((e) => zodExprToTsType(e, sf, allSources, seen).typeText);
        return { typeText: elems.join(" | "), optional };
      }
      if (method === "object" && cur.arguments[0] && ts.isObjectLiteralExpression(cur.arguments[0])) {
        const parts: string[] = [];
        for (const prop of cur.arguments[0].properties) {
          if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue;
          const key = prop.name.text;
          const { typeText, optional: propOpt } = zodExprToTsType(prop.initializer, sf, allSources, seen);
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
): string | undefined {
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
    for (const prop of init.arguments[0].properties) {
      if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue;
      const key = prop.name.text;
      const { typeText, optional } = zodExprToTsType(prop.initializer, schemaSf, allSources);
      parts.push(`${key}${optional ? "?" : ""}: ${typeText}`);
    }
    return `{ ${parts.join("; ")} }`;
  }
  return undefined;
}

function isZodInferAlias(typeNode: ts.TypeNode, schemaName: string, sf: ts.SourceFile): boolean {
  const raw = typeNode.getText(sf).replace(/\s+/g, " ").trim();
  return raw === `z.infer<typeof ${schemaName}>` || raw === `z.input<typeof ${schemaName}>`;
}

export function extractRegistryEntry(atomDir: string): RegistryEntry | undefined {
  const indexPath = path.join(atomDir, "index.tsx");
  if (!fs.existsSync(indexPath)) return undefined;

  const text = fs.readFileSync(indexPath, "utf8");
  const sf = parseSourceFile(indexPath, text);
  const allSources: ts.SourceFile[] = [sf];
  for (const relUtils of ["utils/index.tsx", "utils/index.ts"]) {
    const uPath = path.join(atomDir, relUtils);
    if (fs.existsSync(uPath)) {
      allSources.push(parseSourceFile(uPath, fs.readFileSync(uPath, "utf8")));
    }
  }
  const atomName = path.basename(atomDir);
  const propsName = `${atomName}Props`;
  const propsSchemaName = `${atomName}PropsSchema`;

  let name = atomName;
  let tier = "atom";
  let useWhen = "";
  let avoidWhen = "";
  let example = "";
  let propsSignature = `{}`;

  for (const stmt of sf.statements) {
    if (ts.isInterfaceDeclaration(stmt) && stmt.name.text === propsName) {
      propsSignature = formatPropsMembers(stmt.members, sf);
    } else if (ts.isTypeAliasDeclaration(stmt) && stmt.name.text === propsName) {
      if (ts.isTypeLiteralNode(stmt.type)) {
        propsSignature = formatPropsMembers(stmt.type.members, sf);
      } else if (isZodInferAlias(stmt.type, propsSchemaName, sf)) {
        propsSignature =
          extractPropsFromZodSchema(sf, propsSchemaName, allSources) ??
          stmt.type.getText(sf).replace(/\s+/g, " ").trim();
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

  return { name, tier, useWhen, avoidWhen, example, propsSignature };
}

export function generateRegistry(rootDir: string): string {
  const entries: RegistryEntry[] = [];

  if (fs.existsSync(rootDir)) {
    for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const candidate = path.join(rootDir, entry.name);
      const parsed = extractRegistryEntry(candidate);
      if (parsed) entries.push(parsed);
    }
  }

  entries.sort((a, b) => {
    const tierDiff = (TIER_ORDER[a.tier] ?? 99) - (TIER_ORDER[b.tier] ?? 99);
    return tierDiff !== 0 ? tierDiff : a.name.localeCompare(b.name);
  });

  const lines: string[] = [
    "# Component Registry",
    "",
    "> Auto-generated by `scripts/gen-registry.ts`. Do not edit by hand.",
    "",
  ];

  if (entries.length === 0) {
    lines.push("_No components registered yet._", "");
    return lines.join("\n");
  }

  for (const e of entries) {
    lines.push(`### \`${e.name}\` (\`${e.tier}\`)`);
    lines.push(`- **Use when:** ${e.useWhen}`);
    lines.push(`- **Avoid when:** ${e.avoidWhen}`);
    lines.push(`- **Props:** \`${e.propsSignature}\``);
    lines.push("- **Example:**");
    lines.push("  ```tsx");
    lines.push(`  ${e.example}`);
    lines.push("  ```");
    lines.push("");
  }

  return lines.join("\n");
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  let rootDir = path.resolve(process.cwd(), "src/components/atoms");
  let outFile: string | undefined;
  let toStdout = false;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--root" && args[i + 1]) {
      rootDir = path.resolve(process.cwd(), args[++i]);
    } else if (args[i] === "--out" && args[i + 1]) {
      outFile = path.resolve(process.cwd(), args[++i]);
    } else if (args[i] === "--stdout") {
      toStdout = true;
    }
  }

  const markdown = generateRegistry(rootDir);
  if (toStdout) {
    process.stdout.write(markdown);
    process.exit(0);
  }

  const targetOut = outFile ?? path.join(rootDir, "registry.md");
  fs.mkdirSync(path.dirname(targetOut), { recursive: true });
  fs.writeFileSync(targetOut, markdown, "utf8");
  console.log(`[pottery:registry] Wrote ${targetOut}`);
}

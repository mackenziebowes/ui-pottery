import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

export interface Violation {
  rule: string;
  file: string;
  message: string;
}

interface ParsedMeta {
  name?: string;
  tier?: string;
  useWhen?: string;
  avoidWhen?: string;
  example?: string;
}

const FORBIDDEN_VIEW_CALLS = new Set([
  "useState",
  "useEffect",
  "useLayoutEffect",
  "useRef",
  "useReducer",
  "useContext",
  "fetch",
]);

const VALID_TIERS = new Set(["atom", "molecule", "organism"]);

const HEX_COLOR_RE =
  /(?:^|[^a-zA-Z0-9_-])(#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8}))(?![0-9a-zA-Z_-])/;

const FUNC_COLOR_RE =
  /(?:^|[^a-zA-Z0-9_-])((?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color|color-mix)\()/i;

function findHardcodedColor(text: string): string | undefined {
  const hexMatch = HEX_COLOR_RE.exec(text);
  if (hexMatch) return hexMatch[1];
  const funcMatch = FUNC_COLOR_RE.exec(text);
  if (funcMatch) return funcMatch[1];
  return undefined;
}

function parseSource(filePath: string, content: string): ts.SourceFile {
  const kind = filePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, kind);
}

function hasExportModifier(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  const mods = ts.getModifiers(node);
  return Boolean(mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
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

function parseComponentMeta(sf: ts.SourceFile): { found: boolean; exported: boolean; meta: ParsedMeta } {
  let found = false;
  let exported = false;
  const meta: ParsedMeta = {};

  for (const stmt of sf.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    for (const decl of stmt.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name) || decl.name.text !== "componentMeta" || !decl.initializer) {
        continue;
      }
      found = true;
      exported = hasExportModifier(stmt);
      const init = unwrapAsConst(decl.initializer);
      if (!ts.isObjectLiteralExpression(init)) continue;
      for (const prop of init.properties) {
        if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue;
        const key = prop.name.text;
        const val = readStringLiteral(prop.initializer);
        if (key === "name" && val !== undefined) meta.name = val;
        if (key === "tier" && val !== undefined) meta.tier = val;
        if (key === "useWhen" && val !== undefined) meta.useWhen = val;
        if (key === "avoidWhen" && val !== undefined) meta.avoidWhen = val;
        if (key === "example" && val !== undefined) meta.example = val;
      }
    }
  }

  return { found, exported, meta };
}

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectTsFiles(full));
    } else if (entry.isFile() && (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx"))) {
      out.push(full);
    }
  }
  return out.sort();
}

function findComments(content: string): string[] {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.JSX, content);
  const found: string[] = [];
  let token = scanner.scan();
  while (token !== ts.SyntaxKind.EndOfFileToken) {
    if (
      token === ts.SyntaxKind.SingleLineCommentTrivia ||
      token === ts.SyntaxKind.MultiLineCommentTrivia
    ) {
      found.push(scanner.getTokenText());
    }
    token = scanner.scan();
  }
  return found;
}

function containsJsx(node: ts.Node): boolean {
  let has = false;
  function visit(n: ts.Node): void {
    if (has) return;
    if (
      ts.isJsxElement(n) ||
      ts.isJsxSelfClosingElement(n) ||
      ts.isJsxFragment(n)
    ) {
      has = true;
      return;
    }
    ts.forEachChild(n, visit);
  }
  visit(node);
  return has;
}

function hasZodImport(sf: ts.SourceFile): boolean {
  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    const mod = stmt.moduleSpecifier.text;
    if (mod === "zod" || mod === "zod/v4") return true;
  }
  return false;
}

function isZodCall(expr: ts.Expression, method?: string): boolean {
  const unwrapped = unwrapAsConst(expr);
  if (!ts.isCallExpression(unwrapped)) return false;
  let callee: ts.Expression = unwrapped.expression;
  while (ts.isCallExpression(callee)) {
    callee = callee.expression;
  }
  if (!ts.isPropertyAccessExpression(callee)) return false;
  const root = callee.expression;
  if (ts.isIdentifier(root) && root.text === "z") {
    return method ? callee.name.text === method : true;
  }
  if (ts.isCallExpression(root)) {
    return isZodCall(root);
  }
  return false;
}

function findExportedIdentifier(sf: ts.SourceFile, name: string): ts.VariableDeclaration | undefined {
  for (const stmt of sf.statements) {
    if (ts.isVariableStatement(stmt) && hasExportModifier(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.name.text === name) {
          return decl;
        }
      }
    }
  }
  return undefined;
}

function hasExportedName(sf: ts.SourceFile, name: string): boolean {
  for (const stmt of sf.statements) {
    if (ts.isExportDeclaration(stmt) && stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
      for (const spec of stmt.exportClause.elements) {
        if (spec.name.text === name) return true;
      }
    }
    if (
      (ts.isInterfaceDeclaration(stmt) ||
        ts.isTypeAliasDeclaration(stmt) ||
        ts.isFunctionDeclaration(stmt)) &&
      hasExportModifier(stmt) &&
      stmt.name?.text === name
    ) {
      return true;
    }
    if (ts.isVariableStatement(stmt) && hasExportModifier(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.name.text === name) return true;
      }
    }
  }
  return false;
}

function checkEscapePropsInType(
  sf: ts.SourceFile,
  propsName: string,
  schemaName: string,
): string[] {
  const found: Set<string> = new Set();

  for (const stmt of sf.statements) {
    if (ts.isInterfaceDeclaration(stmt) && stmt.name.text === propsName) {
      for (const member of stmt.members) {
        if (ts.isPropertySignature(member) && ts.isIdentifier(member.name)) {
          if (member.name.text === "className" || member.name.text === "style") {
            found.add(member.name.text);
          }
        }
      }
    }
    if (ts.isTypeAliasDeclaration(stmt) && stmt.name.text === propsName && ts.isTypeLiteralNode(stmt.type)) {
      for (const member of stmt.type.members) {
        if (ts.isPropertySignature(member) && ts.isIdentifier(member.name)) {
          if (member.name.text === "className" || member.name.text === "style") {
            found.add(member.name.text);
          }
        }
      }
    }
  }

  const schemaDecl = findExportedIdentifier(sf, schemaName);
  if (schemaDecl?.initializer) {
    const init = unwrapAsConst(schemaDecl.initializer);
    if (ts.isCallExpression(init) && init.arguments.length > 0 && ts.isObjectLiteralExpression(init.arguments[0])) {
      for (const prop of init.arguments[0].properties) {
        if (ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name)) {
          if (prop.name.text === "className" || prop.name.text === "style") {
            found.add(prop.name.text);
          }
        }
      }
    }
  }

  return Array.from(found);
}

function checkDiscriminatedUnionType(sf: ts.SourceFile, stateName: string): boolean {
  for (const stmt of sf.statements) {
    if (!ts.isTypeAliasDeclaration(stmt) || stmt.name.text !== stateName) continue;
    if (!ts.isUnionTypeNode(stmt.type)) return false;
    return stmt.type.types.every((member) => {
      if (!ts.isTypeLiteralNode(member)) return false;
      return member.members.some(
        (m) =>
          ts.isPropertySignature(m) &&
          ts.isIdentifier(m.name) &&
          (m.name.text === "kind" || m.name.text === "status"),
      );
    });
  }
  return false;
}

function checkStateSchemaDiscriminated(sf: ts.SourceFile, schemaName: string): boolean {
  const decl = findExportedIdentifier(sf, schemaName);
  if (!decl?.initializer) return false;
  const init = unwrapAsConst(decl.initializer);
  if (!ts.isCallExpression(init)) return false;
  if (!isZodCall(init, "discriminatedUnion")) return false;
  if (init.arguments.length < 2) return false;
  const key = readStringLiteral(init.arguments[0]);
  return key === "kind" || key === "status";
}

export function lintAtomDir(atomDir: string): Violation[] {
  const violations: Violation[] = [];
  const atomName = path.basename(atomDir);
  const indexPath = path.join(atomDir, "index.tsx");

  if (!fs.existsSync(indexPath)) {
    return [{ rule: "ATOM-01", file: indexPath, message: "Missing index.tsx in atom folder" }];
  }

  const allFiles = collectTsFiles(atomDir);
  let totalTokens = 0;

  for (const file of allFiles) {
    const text = fs.readFileSync(file, "utf8");
    const nonEmptyLines = text.split(/\r?\n/).filter((l) => l.trim().length > 0).length;
    const estTokens = Math.ceil(text.length / 4);
    totalTokens += estTokens;

    if (nonEmptyLines > 120) {
      violations.push({
        rule: "ATOM-09",
        file,
        message: `File has ${nonEmptyLines} non-empty lines (max 120)`,
      });
    }
    if (estTokens > 1500) {
      violations.push({
        rule: "ATOM-09",
        file,
        message: `File has ~${estTokens} tokens (max 1500)`,
      });
    }

    const comments = findComments(text);
    if (comments.length > 0) {
      violations.push({
        rule: "ATOM-10",
        file,
        message: `Found ${comments.length} comment(s); zero comments allowed (code-is-law)`,
      });
    }

    const fileSf = parseSource(file, text);
const AD_HOC_KEYFRAME_RE = /\banimate-\[[^\]]+\]/;

function findAdHocKeyframe(text: string): string | undefined {
  const m = text.match(AD_HOC_KEYFRAME_RE);
  return m ? m[0] : undefined;
}

function scanColors(node: ts.Node): void {
      if (
        (ts.isStringLiteral(node) ||
          ts.isNoSubstitutionTemplateLiteral(node) ||
          ts.isTemplateHead(node) ||
          ts.isTemplateMiddle(node) ||
          ts.isTemplateTail(node)) &&
        !(node.parent && ts.isImportDeclaration(node.parent))
      ) {
        const hit = findHardcodedColor(node.text);
        if (hit) {
          violations.push({
            rule: "ATOM-12",
            file,
            message: `Hardcoded CSS color "${hit}" forbidden; use var(--token) or semantic Tailwind classes`,
          });
        }
        const keyframeHit = findAdHocKeyframe(node.text);
        if (keyframeHit) {
          violations.push({
            rule: "ATOM-13",
            file,
            message: `Ad-hoc keyframe "${keyframeHit}" forbidden; use a closed pottery-* motion preset class from tokens.md`,
          });
        }
      }
      ts.forEachChild(node, scanColors);
    }
    scanColors(fileSf);
  }

  if (totalTokens > 5000) {
    violations.push({
      rule: "ATOM-09",
      file: atomDir,
      message: `Folder has ~${totalTokens} tokens (max 5000)`,
    });
  }

  const indexText = fs.readFileSync(indexPath, "utf8");
  const indexSf = parseSource(indexPath, indexText);

  const propsName = `${atomName}Props`;
  const propsSchemaName = `${atomName}PropsSchema`;
  const stateName = `${atomName}State`;
  const stateSchemaName = `${atomName}StateSchema`;

  let hasPropsType = false;
  for (const stmt of indexSf.statements) {
    if (
      (ts.isInterfaceDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt)) &&
      stmt.name.text === propsName &&
      hasExportModifier(stmt)
    ) {
      hasPropsType = true;
    }
  }
  if (!hasPropsType) {
    violations.push({
      rule: "ATOM-01",
      file: indexPath,
      message: `Must export interface or type ${propsName} in index.tsx`,
    });
  }

  const { found: metaFound, exported: metaExported, meta } = parseComponentMeta(indexSf);
  if (!metaFound || !metaExported) {
    violations.push({
      rule: "ATOM-02",
      file: indexPath,
      message: "Must export const componentMeta = { name, tier, useWhen, avoidWhen, example } as const",
    });
  } else {
    if (meta.name !== atomName) {
      violations.push({
        rule: "ATOM-02",
        file: indexPath,
        message: `componentMeta.name (${meta.name ?? "missing"}) must match folder name "${atomName}"`,
      });
    }
    if (!meta.tier || !VALID_TIERS.has(meta.tier)) {
      violations.push({
        rule: "ATOM-02",
        file: indexPath,
        message: `componentMeta.tier must be "atom" | "molecule" | "organism"`,
      });
    }
    if (!meta.useWhen || meta.useWhen.length < 20) {
      violations.push({
        rule: "ATOM-02",
        file: indexPath,
        message: "componentMeta.useWhen must be a string with length >= 20",
      });
    }
    if (!meta.avoidWhen || meta.avoidWhen.length < 10) {
      violations.push({
        rule: "ATOM-02",
        file: indexPath,
        message: "componentMeta.avoidWhen must be a string with length >= 10",
      });
    }
    if (!meta.example || !meta.example.includes(`<${atomName}`)) {
      violations.push({
        rule: "ATOM-02",
        file: indexPath,
        message: `componentMeta.example must contain "<${atomName}"`,
      });
    }
  }

  let componentBody: ts.Block | ts.ConciseBody | undefined;

  for (const stmt of indexSf.statements) {
    if (ts.isFunctionDeclaration(stmt)) {
      const fnName = stmt.name?.text ?? "";
      if (fnName === atomName) {
        componentBody = stmt.body;
      } else {
        violations.push({
          rule: "ATOM-03",
          file: indexPath,
          message: `Forbidden helper function "${fnName}" in index.tsx; move helpers to ./utils`,
        });
      }
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        const varName = ts.isIdentifier(decl.name) ? decl.name.text : "";
        if (varName === atomName) {
          if (decl.initializer && (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer))) {
            componentBody = decl.initializer.body;
          }
        } else if (varName !== "componentMeta" && varName !== propsSchemaName) {
          violations.push({
            rule: "ATOM-03",
            file: indexPath,
            message: `Forbidden constant/helper "${varName}" in index.tsx; move to ./utils`,
          });
        }
      }
    }
  }

  const viewsDir = path.join(atomDir, "views");
  const viewsIndexTsx = path.join(viewsDir, "index.tsx");
  const viewsIndexTs = path.join(viewsDir, "index.ts");
  if (!fs.existsSync(viewsIndexTsx) && !fs.existsSync(viewsIndexTs)) {
    violations.push({
      rule: "ATOM-04",
      file: viewsDir,
      message: "views/ must expose a barrel index.tsx (or index.ts)",
    });
  }

  for (const stmt of indexSf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    const spec = stmt.moduleSpecifier.text;
    if (spec.startsWith("./views/") || spec.startsWith("./utils/")) {
      violations.push({
        rule: "ATOM-04",
        file: indexPath,
        message: `Deep import "${spec}" forbidden in index.tsx; import from "./views" or "./utils" barrel`,
      });
    }
  }

  const utilsDir = path.join(atomDir, "utils");
  const utilsIndexTsx = path.join(utilsDir, "index.tsx");
  const utilsIndexTs = path.join(utilsDir, "index.ts");
  const utilsIndexPath = fs.existsSync(utilsIndexTsx)
    ? utilsIndexTsx
    : fs.existsSync(utilsIndexTs)
      ? utilsIndexTs
      : undefined;

  if (fs.existsSync(utilsDir) && !utilsIndexPath) {
    violations.push({
      rule: "ATOM-05",
      file: utilsDir,
      message: "utils/ exists but is missing barrel index.ts or index.tsx",
    });
  }

  let useStateCount = 0;
  let booleanUseStateCount = 0;
  let hasSwitchInComponent = false;
  let hasInlineConditionalJsx = false;

  function scanIndexCalls(node: ts.Node): void {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "useState") {
      useStateCount++;
      const firstArg = node.arguments[0];
      const typeArg = node.typeArguments?.[0];
      if (
        (firstArg && (firstArg.kind === ts.SyntaxKind.TrueKeyword || firstArg.kind === ts.SyntaxKind.FalseKeyword)) ||
        (typeArg && typeArg.kind === ts.SyntaxKind.BooleanKeyword)
      ) {
        booleanUseStateCount++;
      }
    }
    ts.forEachChild(node, scanIndexCalls);
  }
  scanIndexCalls(indexSf);

  if (booleanUseStateCount >= 2) {
    violations.push({
      rule: "ATOM-06",
      file: indexPath,
      message: `Found ${booleanUseStateCount} boolean useState calls; use a discriminated union state`,
    });
  }

  if (componentBody) {
    function scanComponentBody(node: ts.Node): void {
      if (ts.isSwitchStatement(node)) {
        hasSwitchInComponent = true;
      }
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
        if (containsJsx(node.right)) {
          hasInlineConditionalJsx = true;
        }
      }
      if (ts.isConditionalExpression(node)) {
        if (containsJsx(node.whenTrue) || containsJsx(node.whenFalse)) {
          hasInlineConditionalJsx = true;
        }
      }
      ts.forEachChild(node, scanComponentBody);
    }
    scanComponentBody(componentBody);
  }

  if (hasInlineConditionalJsx) {
    violations.push({
      rule: "ATOM-07",
      file: indexPath,
      message: "Inline conditional JSX (&& or ternary) forbidden in index.tsx; route via switch (state.kind) to views/*",
    });
  }

  if (useStateCount > 0 && !hasSwitchInComponent) {
    violations.push({
      rule: "ATOM-07",
      file: indexPath,
      message: "Stateful component in index.tsx must route via exhaustive switch (state.kind)",
    });
  }

  if (fs.existsSync(viewsDir)) {
    for (const viewFile of collectTsFiles(viewsDir)) {
      const base = path.basename(viewFile);
      if (base === "index.ts" || base === "index.tsx") continue;
      const viewSf = parseSource(viewFile, fs.readFileSync(viewFile, "utf8"));
      function scanView(node: ts.Node): void {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
          if (FORBIDDEN_VIEW_CALLS.has(node.expression.text)) {
            violations.push({
              rule: "ATOM-08",
              file: viewFile,
              message: `Forbidden stateful/effect call "${node.expression.text}" inside pure view`,
            });
          }
        }
        ts.forEachChild(node, scanView);
      }
      scanView(viewSf);
    }
  }

  if (meta.tier === "atom") {
    const escapes = checkEscapePropsInType(indexSf, propsName, propsSchemaName);
    if (escapes.length > 0) {
      violations.push({
        rule: "ATOM-09",
        file: indexPath,
        message: `Atoms forbid layout escape props (${escapes.join(", ")})`,
      });
    }
  }

  if (!hasZodImport(indexSf)) {
    violations.push({
      rule: "ATOM-11",
      file: indexPath,
      message: 'index.tsx must import from "zod" for strict PropsSchema',
    });
  }
  const propsSchemaDecl = findExportedIdentifier(indexSf, propsSchemaName);
  if (!propsSchemaDecl?.initializer || !isZodCall(propsSchemaDecl.initializer)) {
    violations.push({
      rule: "ATOM-11",
      file: indexPath,
      message: `Must export const ${propsSchemaName} = z.object(...) in index.tsx`,
    });
  }

  const utilsSf = utilsIndexPath
    ? parseSource(utilsIndexPath, fs.readFileSync(utilsIndexPath, "utf8"))
    : undefined;
  const isStateful = useStateCount > 0 || (utilsSf ? hasExportedName(utilsSf, stateName) : false);

  if (isStateful) {
    if (!utilsSf || !utilsIndexPath) {
      violations.push({
        rule: "ATOM-06",
        file: indexPath,
        message: `Stateful atom must define ${stateName} and ${stateSchemaName} in ./utils`,
      });
    } else {
      const hasValidUnionType = checkDiscriminatedUnionType(utilsSf, stateName);
      const hasValidStateSchema = checkStateSchemaDiscriminated(utilsSf, stateSchemaName);

      if (!hasValidUnionType && !hasValidStateSchema) {
        violations.push({
          rule: "ATOM-06",
          file: utilsIndexPath,
          message: `${stateName} must be a discriminated union keyed on "kind" or "status"`,
        });
      }

      if (!hasZodImport(utilsSf)) {
        violations.push({
          rule: "ATOM-11",
          file: utilsIndexPath,
          message: 'utils/index must import from "zod" for strict StateSchema',
        });
      }
      if (!hasValidStateSchema) {
        violations.push({
          rule: "ATOM-11",
          file: utilsIndexPath,
          message: `Stateful atom must export const ${stateSchemaName} = z.discriminatedUnion("kind" | "status", [...]) in utils/`,
        });
      }
    }
  }

  return violations;
}

export function discoverAtomDirs(rootDir: string): string[] {
  if (!fs.existsSync(rootDir)) return [];
  const dirs: string[] = [];
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(rootDir, entry.name);
    if (fs.existsSync(path.join(candidate, "index.tsx"))) {
      dirs.push(candidate);
    }
  }
  return dirs.sort();
}

export function lintRoot(rootDir: string): Violation[] {
  const dirs = discoverAtomDirs(rootDir);
  return dirs.flatMap((d) => lintAtomDir(d));
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  let rootDir = path.resolve(process.cwd(), "src/components/atoms");
  const targets: string[] = [];

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--root" && args[i + 1]) {
      rootDir = path.resolve(process.cwd(), args[++i]);
    } else {
      targets.push(path.resolve(process.cwd(), args[i]));
    }
  }

  if (targets.length === 0 && !fs.existsSync(rootDir)) {
    console.log(`[pottery:lint] No atoms directory at ${rootDir} (0 atoms checked).`);
    process.exit(0);
  }

  const dirs = targets.length > 0 ? targets : discoverAtomDirs(rootDir);
  if (dirs.length === 0) {
    console.log(`[pottery:lint] 0 atoms found under ${rootDir}.`);
    process.exit(0);
  }

  const violations = dirs.flatMap((d) => lintAtomDir(d));
  if (violations.length === 0) {
    console.log(`[pottery:lint] OK (${dirs.length} atom(s) passed ATOM-01..ATOM-13).`);
    process.exit(0);
  }

  for (const v of violations) {
    console.error(`[${v.rule}] ${v.file}: ${v.message}`);
  }
  console.error(`[pottery:lint] FAILED with ${violations.length} violation(s).`);
  process.exit(1);
}

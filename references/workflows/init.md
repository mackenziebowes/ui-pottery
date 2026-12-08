# Workflow 0: `init` *(Stack Gate & Project Wiring)*

**Purpose:** Verify that the target repository matches the `ui-pottery` stack before wiring `scripts/lint-atoms.ts`, `scripts/gen-registry.ts`, `scripts/gen-tokens.ts`, `scripts/pottery-storybook.ts`, `package.json` scripts, and `.agents/plugins.json`.

**Stages:** `audit-stack` → `turn.stop` → `wire-project` → `turn.stop` → `verify-init` → `done`

---

## Stage 1: `audit-stack`

Inspect `<project>/package.json`, lockfiles, and config files to verify **all 7 stack requirements**:

1. **Bun:** `bun` available on PATH and project uses `bun.lock` / `bun.lockb` or Bun scripts.
2. **TypeScript:** `typescript` in `package.json` (`dependencies` or `devDependencies`) and `tsconfig.json` present.
3. **React:** `react` and `react-dom` in `package.json`.
4. **shadcn:** `components.json` present at project root (or configured frontend root).
5. **ui-sdk:** `@ui-sdk/core` or `@ui-sdk/react` in `package.json`.
6. **Zod:** `zod` in `package.json`.
7. **Storybook:** `.storybook/main.ts` or `.storybook/main.js` present and `storybook` in `package.json`.

### Gate Decision

- **Not a React/TS/Bun UI project** (e.g., Rust CLI, static HTML site, non-React app):
  - Do **not** copy scripts or edit `package.json`.
  - Write `<Artifact Directory Path>/ui-pottery-state.json` with `{"workflow": "init", "stage": "done", "status": "done"}`.
  - Report which stack checks failed and stop cleanly.
- **React/TS/Bun UI project missing specific dependencies** (e.g., missing `zod`, `components.json`, or `@ui-sdk/react`):
  - Do **not** silently install missing dependencies.
  - List the exact missing items and ask the user whether to install/initialize them first or abort `init`.
  - Keep `ui-pottery-state.json` at `"stage": "audit-stack"` (or `"done"` if aborting).
- **All 7 requirements pass:**
  - Write `<Artifact Directory Path>/ui-pottery-state.json`:
    ```json
    {"workflow": "init", "stage": "wire-project", "status": "scheduled", "target": "<project>", "delaySeconds": 10}
    ```
  - Call `schedule` (`DurationSeconds: 10`, `TimerCondition: "any"`, `Prompt: "[ui-pottery] init stage wire-project: copy lint-atoms.ts, gen-registry.ts, gen-tokens.ts, and pottery-storybook.ts, wire package.json and .agents/plugins.json."`).
  - Summarize the stack audit and **end your turn**.

---

## Stage 2: `wire-project`

1. Copy `scripts/lint-atoms.ts`, `scripts/gen-registry.ts`, `scripts/gen-tokens.ts`, and `scripts/pottery-storybook.ts` from this plugin (`<plugin>/scripts/`) into `<project>/scripts/`.
2. Ensure `<project>/package.json` has:
   ```json
   "pottery:lint": "bun scripts/lint-atoms.ts",
   "pottery:registry": "bun scripts/gen-registry.ts",
   "pottery:tokens": "bun scripts/gen-tokens.ts",
   "pottery:storybook": "bun scripts/pottery-storybook.ts"
   ```
3. Ensure `<project>/.agents/plugins.json` registers this plugin path (`/home/mpb/dev/products/mbsi/agent-tools/plugins/ui-pottery`) so sessions in that repo load `ui-pottery` automatically.
4. Ensure the atoms root directory exists (default `src/components/atoms`).
5. Update `<Artifact Directory Path>/ui-pottery-state.json`:
   ```json
   {"workflow": "init", "stage": "verify-init", "status": "scheduled", "target": "<project>", "delaySeconds": 10}
   ```
6. Call `schedule` (`DurationSeconds: 10`, `TimerCondition: "any"`, `Prompt: "[ui-pottery] init stage verify-init: run pottery:lint, pottery:registry, and pottery:tokens."`).
7. Summarize what was wired and **end your turn**.

---

## Stage 3: `verify-init`

1. Run `bun run pottery:lint`, `bun run pottery:registry`, and `bun run pottery:tokens` inside `<project>`.
2. Confirm all three exit `0` with no errors.
3. Update `<Artifact Directory Path>/ui-pottery-state.json`:
   ```json
   {"workflow": "init", "stage": "done", "status": "done", "target": "<project>"}
   ```
4. Report the verified setup and next workflow (`throw`, `glaze`, `compose`, or `graduate`).

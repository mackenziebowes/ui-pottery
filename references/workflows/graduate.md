# Workflow 4: `graduate` *(Codebase DRY Pass & Registry Sync)*

**Purpose:** Extract repeated helpers/hooks from `**/utils/*` into shared utilities and resync `registry.md`.

**Stages:** `scan-utils` → `turn.stop` → `graduate-shared-utils` → `turn.stop` → `lint-and-regen-registry` → `done`

---

## Stage 1: `scan-utils`
1. Scan **only** `**/utils/*` across all component folders under `<atomsRoot>`.
2. Identify repeated shapes (e.g., settle timers, press/gesture hooks, formatters, audio/haptic wrappers) appearing in `>= 2` components.
3. Advance `ui-pottery-state.json` to `graduate-shared-utils`, call `schedule`, and **end your turn**.

## Stage 2: `graduate-shared-utils`
1. Extract repeated utilities into `@/utils` (or `<src>/utils/`), keeping Zod schemas and types clean.
2. Re-export or import them from each component's `utils/` barrel without breaking `ATOM-04` or `ATOM-05`.
3. Advance `ui-pottery-state.json` to `lint-and-regen-registry`, call `schedule`, and **end your turn**.

## Stage 3: `lint-and-regen-registry`
1. Run `bun run pottery:lint` and `bun run pottery:registry` across the project.
2. Confirm both exit `0` and mark `ui-pottery-state.json` `"stage": "done", "status": "done"`.

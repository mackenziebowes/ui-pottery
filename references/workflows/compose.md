# Workflow 3: `compose` *(Reading Registry — Steepest-Descent Reuse)*

**Purpose:** Inject the live auto-generated `registry.md` before screen composition so reusing tested primitives is cheaper than rolling raw `<div>`s.

**Stages:** `read-registry` → `turn.stop` → `pick-components` → `turn.stop` → `compose-screen` → `turn.stop` → `self-critic` → `turn.stop` → `self-repair` → `done`

---

## Stage 1: `read-registry`
1. Run `bun run pottery:registry` (if stale or missing) and read `<atomsRoot>/registry.md`.
2. Advance `ui-pottery-state.json` to `pick-components`, call `schedule`, and **end your turn**.

## Stage 2: `pick-components`
1. Map every screen requirement to existing registry atoms/molecules using `useWhen` and `avoidWhen`.
2. Flag any missing primitive to spin off via `throw` rather than faking it inline with raw markup.
3. Advance `ui-pottery-state.json` to `compose-screen`, call `schedule`, and **end your turn**.

## Stage 3: `compose-screen`
1. Wire the screen using only domain-fact props and picked components (plus shadcn / `@ui-sdk/*` layout primitives where appropriate).
2. Advance `ui-pottery-state.json` to `self-critic`, call `schedule`, and **end your turn**.

## Stage 4: `self-critic`
1. Audit against Mind 3: did hyperlexical prose walls, redundant labels, or raw `<div>` re-implementations of existing atoms sneak in?
2. Advance `ui-pottery-state.json` to `self-repair`, call `schedule`, and **end your turn**.

## Stage 5: `self-repair`
1. Replace any slipped raw markup with registry primitives and trim unnecessary prose.
2. Mark `ui-pottery-state.json` `"stage": "done", "status": "done"`.

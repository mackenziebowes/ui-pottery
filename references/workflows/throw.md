# Workflow 1: `throw` *(Clay on the Wheel — Make It Exist)*

**Purpose:** Create a working atom or molecule without glazing it prematurely, then structure it cleanly under `ATOM-01`–`ATOM-13`.

**Stages:** `make-it-exist` → `turn.stop` → `self-clean-up` → `turn.stop` → `self-critic` → `turn.stop` → `self-repair` → `done`

---

## Stage 1: `make-it-exist`
1. Read `src/components/atoms/tokens.md` and the `ui-sdk` skill (`SKILL.md` + `node_modules/@ui-sdk/react/docs/styling-and-animation.md`) first so design tokens (`var(--...)`) and `@ui-sdk/react` interactive primitives (`Button`, `Toggle`, `SegmentedControl`, `Tabs`, `Toast`, `Popover`) are in front of you before writing views; never hardcode hex, `rgb()`, `hsl()`, `oklch()`, etc. (`ATOM-12`).
2. Compose `@ui-sdk/react` parts for interactive atoms/molecules so DOM nodes stay persistent across states and keyboard/roving focus work natively. Make the component render and function inside `<atomsRoot>/<Name>/`. Focus 100% on existence and behavior; do not add sensory juice or premature abstractions yet.
3. Update `ui-pottery-state.json` to `{"workflow": "throw", "stage": "self-clean-up", "status": "scheduled", "target": "<Name>", "delaySeconds": 10}`.
4. Call `schedule` (`DurationSeconds: 10`, `TimerCondition: "any"`, `Prompt: "[ui-pottery] throw stage self-clean-up: organize <Name> into ATOM-01..ATOM-13 structure."`) and **end your turn**.

## Stage 2: `self-clean-up`
1. Read `references/atom-contract.md`.
2. Split `<Name>/` into:
   - `index.tsx`: `<Name>Props`, `<Name>PropsSchema` (`z.object(...)`), `componentMeta`, controller hooks, and exhaustive `switch (state.kind)` router.
   - `views/index.tsx` + pure stateless `views/*View.tsx`.
   - `utils/index.tsx` (or `index.ts`): `<Name>StateSchema` (`z.discriminatedUnion("kind", [...])` if stateful), transition helpers, constants, custom hooks.
3. Strip every comment (`ATOM-10`: code-is-law).
4. Update `ui-pottery-state.json` to `{"workflow": "throw", "stage": "self-critic", "status": "scheduled", "target": "<Name>", "delaySeconds": 10}`, call `schedule`, and **end your turn**.

## Stage 3: `self-critic`
1. Run `bun run pottery:lint <atomDir>` to check `ATOM-01`–`ATOM-13`.
2. Audit against Mind 3 (modal human): did hyperlexical prose, unnecessary labels, or `className`/`style` escape props sneak in? Is `componentMeta.useWhen` sharp and specific?
3. Record all defects, update `ui-pottery-state.json` to `{"workflow": "throw", "stage": "self-repair", "status": "scheduled", "target": "<Name>", "delaySeconds": 10}`, call `schedule`, and **end your turn**.

## Stage 4: `self-repair`
1. Fix every defect identified in `self-critic`.
2. Run `bun run pottery:lint` and `bun run pottery:registry`, confirming both exit `0`.
3. Update `ui-pottery-state.json` to `{"workflow": "throw", "stage": "done", "status": "done", "target": "<Name>"}`.

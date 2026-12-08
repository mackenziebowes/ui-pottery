# Workflow 2: `glaze` *(Add the Juice — Separate Sensory Polish)*

**Purpose:** Layer human-natural tactile, spatial, and sensory delight onto an already-clean component without breaking `ATOM-01`–`ATOM-13`.

**Stages:** `survey-the-component` → `turn.stop` → `plan-the-juice` → `turn.stop` → `add-the-juice` → `turn.stop` → `self-critic` → `turn.stop` → `self-repair` → `turn.stop` → `self-clean-up` → `done`

---

## Stage 1: `survey-the-component`
1. Read `<Name>/index.tsx`, `views/`, and `utils/` to map every state transition and user touchpoint.
2. Advance `ui-pottery-state.json` to `plan-the-juice`, call `schedule`, and **end your turn**.

## Stage 2: `plan-the-juice`
1. Read `src/components/atoms/tokens.md`, `references/juice-library.md` (and any repo motion skill if present).
2. Select concrete non-lexical feedback moves per state transition (spring press, directional tick, gentle reject shake, ring closure, tile swap, companion mirror, optional audio/haptic hook) using existing motion/color tokens from `tokens.md`.
3. Advance `ui-pottery-state.json` to `add-the-juice`, call `schedule`, and **end your turn**.

## Stage 3: `add-the-juice`
1. Keep `src/components/atoms/tokens.md` in front of you while editing `views/` and `utils/` — use `var(--...)` or semantic Tailwind classes, never hardcoded CSS color literals (`ATOM-12`) or ad-hoc `animate-[...]` keyframes (`ATOM-13`).
2. Pair `@ui-sdk/react` `data-*` hooks (`data-pressed`, `data-selected`, `data-starting-style`, `data-ending-style`) with closed `pottery-*` motion preset classes (`pottery-press`, `pottery-pop`, `pottery-reject`, `pottery-float`, `pottery-ring`), `tabular-nums`, `prefers-reduced-motion` safety, and optional haptic/audio wrappers inside `views/` and `utils/`.
3. Advance `ui-pottery-state.json` to `self-critic`, call `schedule`, and **end your turn**.

## Stage 4: `self-critic`
1. Run `bun run pottery:storybook scaffold <Name>` (if no story exists) and `bun run pottery:storybook inspect <Name>` so visual inspection happens against real isolated stories.
2. Inspect rendered states/diffs for Cumulative Layout Shift (CLS), `prefers-reduced-motion` compliance, and over-animation.
3. Advance `ui-pottery-state.json` to `self-repair`, call `schedule`, and **end your turn**.

## Stage 5: `self-repair`
1. Fix visual, physics, or accessibility defects from `self-critic`.
2. Advance `ui-pottery-state.json` to `self-clean-up`, call `schedule`, and **end your turn**.

## Stage 6: `self-clean-up`
1. Run `bun run pottery:lint` and `bun run pottery:registry` to verify `ATOM-01`–`ATOM-13` still pass (pure `views/`, zero comments, valid Zod schemas, no hardcoded colors, no ad-hoc keyframes).
2. Mark `ui-pottery-state.json` `"stage": "done", "status": "done"`.

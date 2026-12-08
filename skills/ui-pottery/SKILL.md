---
name: ui-pottery
description: >-
  Project-scoped UI workflow router with turn.stop isolation, ATOM-01..ATOM-13
  AST linting (strict Zod schemas, no hardcoded CSS colors, no ad-hoc keyframes), and
  docs-from-code registry/token generation. Routes to five single-goal workflows:
  `init` (gate & wire Bun/TS/React/shadcn/ui-sdk/Zod projects), `throw` (build an
  atom/molecule), `glaze` (layer tactile/sensory polish), `compose` (build screens
  from registry.md), and `graduate` (extract shared **/utils/* & regen registry).
  Use when invoking /ui-pottery or building, polishing, or composing UI
  components in a ui-pottery project.
---

# UI Pottery

UI Pottery separates component creation, sensory polish, screen composition, DRY graduation, and project initialization into single-goal turns separated by `turn.stop` boundaries.

## Workflow Router

Classify the request into one of the five workflows and read **only** its reference file (relative to this plugin's root `references/workflows/`):

| Workflow | Trigger / Intent | Reference |
| :--- | :--- | :--- |
| **`init`** | New project setup, or target project lacks `scripts/lint-atoms.ts` / `pottery:lint` in `package.json` | `references/workflows/init.md` |
| **`throw`** | Create a new atom or molecule from scratch | `references/workflows/throw.md` |
| **`glaze`** | Add tactile motion, spring physics, directional cues, or audio/haptics to an existing clean component | `references/workflows/glaze.md` |
| **`compose`** | Build a screen or feature using existing registry primitives | `references/workflows/compose.md` |
| **`graduate`** | Periodic DRY pass across `**/utils/*` + full lint & `registry.md` regeneration | `references/workflows/graduate.md` |

> **Auto-route to `init`:** Before running `throw`, `glaze`, `compose`, or `graduate`, check whether `<project>/scripts/lint-atoms.ts` and `"pottery:lint"` in `<project>/package.json` exist. If not, run `init` first so the project stack (`bun`, `typescript`, `react`, `shadcn`, `ui-sdk`, `zod`) is verified and wired.

## State File

Store per-conversation workflow state at:

```text
<Artifact Directory Path>/ui-pottery-state.json
```

Schema:

```json
{
  "workflow": "init | throw | glaze | compose | graduate",
  "stage": "<current stage name> | done",
  "status": "running | scheduled | waiting_subagents | done",
  "target": "<component or screen path>",
  "delaySeconds": 10
}
```

## Mandatory `turn.stop` Rule

**Never execute two stages in the same turn.** After completing the current stage:
1. Update `<Artifact Directory Path>/ui-pottery-state.json` to the next stage with `"status": "scheduled"`.
2. Call `schedule` with `DurationSeconds: 10` (or user-specified delay), `TimerCondition: "any"`, and a concise prompt naming the next workflow and stage.
3. Summarize the completed stage and **end your turn immediately** (call no more tools).

`hooks/stop-guard.sh` monitors `ui-pottery-state.json`:
- If a `schedule` timer or subagent is active (`fullyIdle: false`), the turn closes cleanly.
- If `fullyIdle: true` while `stage != "done"` and `status != "done"`, the guard blocks premature exit and nudges you back onto the active stage.

## Planning-Model Escalation Rule

Scheduled timer wakeups resume on the execution model when dual-model Plan/Execute mode is active. For high-cognition critique or architecture stages (`self-critic`, `plan-the-juice`, `pick-components`, `audit-stack`):
- If `enter_plan_mode` is available and plan mode is off, call `enter_plan_mode` as your first action on wakeup so the planning model runs the critique/selection and hands execution back via `exit_plan_mode`.
- If `enter_plan_mode` is not present, proceed directly with the stage.

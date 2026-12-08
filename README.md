# UI Pottery

Project-scoped Antigravity workflow-routing plugin for human-natural React/Bun/TypeScript/shadcn/`@ui-sdk`/Zod UI components.

## Project-Scoped Registration

Mount `ui-pottery` **per UI project** via `<repo>/.agents/plugins.json` (do not symlink globally into `~/.gemini/config/plugins/`):

```json
{
  "plugins": [
    "/home/mpb/dev/products/mbsi/agent-tools/plugins/ui-pottery"
  ]
}
```

## Workflows

- **`init`** — Audits the 6 stack gates (`bun`, `typescript`, `react`, `shadcn`, `ui-sdk`, `zod`), copies `scripts/lint-atoms.ts` + `scripts/gen-registry.ts` into `<repo>/scripts/`, and wires `pottery:lint` & `pottery:registry` in `package.json`.
- **`throw`** — Builds a new atom/molecule (`make-it-exist` → `self-clean-up` → `self-critic` → `self-repair`) under `ATOM-01`–`ATOM-11`.
- **`glaze`** — Layers tactile/sensory polish from `references/juice-library.md` onto an existing clean component.
- **`compose`** — Injects the auto-generated `registry.md` before screen composition so reusing primitives is cheaper than writing raw `<div>`s.
- **`graduate`** — Scans `**/utils/*`, extracts shared utilities, and regenerates `registry.md`.

## Running Plugin Tests

```bash
bun test
```

# Component Structural Contract (`ATOM-01` – `ATOM-13`)

Every atom/molecule lives in its own folder `<Name>/` (e.g., `src/components/atoms/TabularCounter/`):

```text
<Name>/
├── index.tsx        # Props + PropsSchema + componentMeta + State Controller + Exhaustive Router ONLY
├── views/
│   ├── index.tsx    # Barrel export for all state views
│   └── *View.tsx    # Pure stateless data-as-juice views
└── utils/
    └── index.tsx    # State types, StateSchema (if stateful), transition math, constants, custom hooks
```

## Rules Enforced by `scripts/lint-atoms.ts`

| Rule ID | Target | Exact Requirement | Why It Exists |
| :--- | :--- | :--- | :--- |
| **`ATOM-01`** | `<Name>/index.tsx` | Must export `interface <Name>Props` or `type <Name>Props` in `index.tsx` (no external `types.ts` indirection). | `gen-registry.ts` extracts the exact call signature in one file parse. |
| **`ATOM-02`** | `<Name>/index.tsx` | Must `export const componentMeta = { name, tier, useWhen, avoidWhen, example } as const` where `name === "<Name>"`, `tier` is `"atom" \| "molecule" \| "organism"`, `useWhen.length >= 20`, `avoidWhen.length >= 10`, and `example` contains `<${Name}`. | Guarantees every component declares its own discovery trigger and negative boundary. |
| **`ATOM-03`** | `<Name>/index.tsx` | Forbid top-level `function` declarations or non-`componentMeta` / non-`<Name>PropsSchema` constants in `index.tsx`. Move helpers, state types, custom hooks, and constants to `./utils` (or `@/utils`). | Keeps `index.tsx` strictly the component controller & router. |
| **`ATOM-04`** | `<Name>/views/index.tsx`, `<Name>/index.tsx` | `views/` must expose `index.tsx` (or `index.ts`). `index.tsx` must import from `"./views"` and `"./utils"` only (forbid deep `./views/*` or `./utils/*` imports). | Decouples controller routing from internal view/util file layout. |
| **`ATOM-05`** | `<Name>/utils/` | If `utils/` exists, it must expose `index.ts` or `index.tsx` holding everything that is neither a view nor the component itself. | Gives `graduate` a single `**/utils/*` scan surface for DRY extraction. |
| **`ATOM-06`** | `<Name>/utils/` + `<Name>/index.tsx` | Forbid `>= 2` boolean `useState` flags in `index.tsx`. Stateful atoms must define `<Name>State` (or `<Name>StateSchema`) as a discriminated union keyed on `kind` or `status`. | Prevents tangled boolean flag combinations; forces explicit state transitions. |
| **`ATOM-07`** | `<Name>/index.tsx` | Component `return` must route via exhaustive `switch (state.kind)` (or `state.status`) to barrel-imported `*View` components. Forbid inline multi-branch JSX (`&&` or ternary JSX) inside `index.tsx`. | Keeps `index.tsx` a pure state router. |
| **`ATOM-08`** | `<Name>/views/*View.tsx` | Pure stateless views: forbid `useState`, `useEffect`, `useLayoutEffect`, `useRef`, `useReducer`, `useContext`, and `fetch` inside `views/*.tsx`. Props must be plain values/callbacks. | Forces every visual state to be an inspectable data-as-juice snapshot. |
| **`ATOM-09`** | Every file in `<Name>/` & `<Name>Props` | Per-file non-empty lines `<= 120` and estimated tokens `<= 1500`; total folder estimated tokens `<= 5000`. Non-layout atoms (`tier === "atom"`) forbid `className` and `style` escape props in `<Name>Props` and `<Name>PropsSchema`. | Prevents god-files and protects baked-in `tabular-nums`/motion physics. |
| **`ATOM-10`** | Every `.ts`/`.tsx` file in `<Name>/` | Zero comments (`//` line comments or `/* ... */` / JSDoc block comments). Typed `componentMeta` in `index.tsx` is the sole prose surface. | Code-is-law; prevents stale prototype comments from ossifying. |
| **`ATOM-11`** | `<Name>/index.tsx` + `<Name>/utils/` | Strict Zod schemas: `index.tsx` must import from `"zod"` and export `<Name>PropsSchema` (`z.object(...)`). Stateful atoms (`useState` in `index.tsx` or `<Name>State` in `utils/`) must import from `"zod"` in `utils/` and export `<Name>StateSchema = z.discriminatedUnion("kind" \| "status", [...])`. | Gives agents and runtime boundaries a single canonical Zod schema for props and state. |
| **`ATOM-12`** | Every `.ts`/`.tsx` file in `<Name>/` | Exhaustive no hardcoded CSS colors: forbid hex (`#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`) and functional CSS color literals (`rgb(`, `rgba(`, `hsl(`, `hsla(`, `hwb(`, `lab(`, `lch(`, `oklab(`, `oklch(`, `color(`, `color-mix(`) in any string or template literal. Use `var(--token)` from `tokens.md` or semantic Tailwind classes (`bg-primary`, `bg-[var(--bg-card)]`). | Enforces single-source design tokens and prevents theme drift across atoms. |
| **`ATOM-13`** | Every `.ts`/`.tsx` file in `<Name>/` | No ad-hoc arbitrary keyframes: forbid `animate-[...]` inside `<Name>/`. Use `@ui-sdk/react` `data-*` state hooks (`data-pressed`, `data-selected`, `data-starting-style`, `data-ending-style`) paired with closed `pottery-*` motion preset classes from `tokens.md`. | Prevents keyframe whack-a-mole and guarantees consistent reduced-motion behavior. |

# Juice Library (`glaze` Workflow Catalog)

Select proven non-lexical feedback moves during `plan-the-juice` instead of inventing prose, labels, or ad-hoc `animate-[...]` keyframes (`ATOM-13`). Pair `@ui-sdk/react` `data-*` state hooks (`data-pressed`, `data-selected`, `data-starting-style`, `data-ending-style`) with closed `pottery-*` motion presets defined in `src/index.css`.

| Juice Move | Human Mechanism (Inspiration) | Closed Preset / `@ui-sdk/react` Hook |
| :--- | :--- | :--- |
| **1. Spring Press Depression** | Tactile confirmation ("Did my tap register?" — Shazam / Nintendo Switch) | `.pottery-press` + `data-pressed:scale-[0.97]` (`touch-action: manipulation`) |
| **2. Directional Tick + Floating Delta** | Pre-attentive gain/loss without reading (Cash App / Duolingo XP) | `.pottery-float` + `tabular-nums` + `var(--pottery-sage)` / `var(--pottery-rose)` |
| **3. Gentle Horizontal Reject Shake** | Safe failure without red-grade shame (NYT Connections / Duolingo) | `.pottery-reject` (one-shot horizontal settle + `var(--pottery-rose-tint)`) |
| **4. Pre-Attentive Ring Closure** | `< 50ms` deficit vs. done decoding (Apple Watch Activity Rings) | `.pottery-ring` (SVG `stroke-dashoffset` transition) + `.pottery-pop` on close |
| **5. Kinesthetic Sliding Indicator** | Physical manipulation over soft-keyboard typing (Duolingo / Connections) | `@ui-sdk/react/segmented-control` `--segmented-control-indicator-*` transition |
| **6. Presence Enter / Exit** | Smooth mount/unmount without DOM-cutout bugs (`@ui-sdk/react`) | `data-starting-style` / `data-ending-style` transitions |
| **7. Sensory Audio / Haptic Hook** | Physical "click" confirmation (Nintendo Joy-Con / Duolingo check chime) | `triggerMicroHaptic()` wrapper in `src/utils/pottery/` |

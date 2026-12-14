/**
 * THE RELABEL INVARIANT — a guard pass that only relabels must not move `resolved`.
 *
 * ## The measurement that made this a function instead of a comment
 *
 * `applyP02BindingGates` writes `isExternalTarget` / `externalReason` / `bindingPolicy` on rows that
 * ALREADY carry `target_symbol_id IS NULL`. It is a classification pass: it can move a row between
 * GAP, external and by_design, and it must never create or destroy a binding.
 *
 * On the ruby sinatra store it was run beside `applyProductionToTestRebind`, which resolves a refused
 * row by UNIQUE BARE NAME with no reachability test. The combined run moved
 * `resolved 9,271 -> 9,290` and **all 19 new bindings were wrong**
 * (`Sinatra::Base#uri` -> `Sinatra::Runner#port`; `Runner` is a class `Base` never includes).
 *
 * Both counts were plausible. GAP fell by exactly the amount the lane expected. Nothing in a
 * summary that reports "GAP fell 1,653" distinguishes that run from a clean one. **The only tell was
 * that `resolved` changed** — so the tell is asserted here rather than described in a report.
 *
 * ## Why both directions
 *
 * A delta of +N is a binding CREATED by evidence that did not exist (the hazard above). A delta of
 * -N is a binding DESTROYED by a pass that should not have touched it. Checking `delta !== 0` covers
 * both; checking only for growth would miss a destructive relabel.
 */
export interface RelabelInvariant {
  delta: number
  ok: boolean
}

/**
 * @param beforeResolved rows carrying a target before the pass
 * @param afterResolved  rows carrying a target after the pass
 */
export function relabelInvariant(beforeResolved: unknown, afterResolved: unknown): RelabelInvariant {
  const delta = Number(afterResolved) - Number(beforeResolved)
  return { delta, ok: delta === 0 }
}

/** Human-readable failure text, so a caller cannot report the violation without naming it. */
export function describeRelabelViolation(inv: RelabelInvariant, before: unknown, after: unknown): string {
  const direction = inv.delta > 0
    ? "rows were BOUND by something other than this pass's evidence (a name-coincidence rebind)"
    : "rows LOST their target (a destructive relabel)"
  return `INVARIANT VIOLATED: resolved moved ${inv.delta} (${before} -> ${after}) — ${direction}. `
    + `This pass may only RELABEL; do not trust this run.`
}

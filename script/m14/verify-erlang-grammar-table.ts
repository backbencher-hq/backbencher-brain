/**
 * ERLANG GRAMMAR TABLE — the pinned grammar's own node table, enumerated.
 *
 *   npx tsx script/m14/verify-erlang-grammar-table.ts
 *
 * ## Why this file exists
 *
 * Five relationship labels are RULED out for this lane (`extends`, `overrides`, `decorates`,
 * `renders`, `mixes_in`), and four of those rulings rest on a claim about the GRAMMAR rather
 * than about the corpus: "the pinned wasm declares no production that could express this".
 *
 * That claim is only falsifiable if someone can re-run the enumeration. It was made by a probe
 * that lived under `script/m14/tmp/` — a working directory, not a citation target — so the
 * spec's ruling pointed at a path no reader could follow. This is that probe, promoted, with
 * the numbers the rulings quote computed from `web-tree-sitter`'s own Language API rather than
 * restated from memory.
 *
 * ## What it measures, and why the split matters
 *
 * `nodeTypeCount` counts SLOTS, not distinct names: the grammar registers one entry per
 * production that shares a name, so `binary_op_expr`, `macro_call_expr` and `unary_op_expr`
 * each appear more than once. A ruling of the form "0 of the N named node types is an
 * inheritance production" must say WHICH N it means — slots, entries, or distinct names — and
 * the lane's figure has been quoted both ways (137 and 132). Both are right about different
 * things, so both are printed here, and the cardinality a reader should cite is the DISTINCT
 * one because a duplicate entry cannot express a production the name does not already have.
 *
 * `nodeTypeIsNamed` is the grammar's own named/anonymous bit; the `_`-prefix heuristic that a
 * hand probe would use is NOT the same test and disagrees on hidden rules.
 *
 * ## Controls
 *
 * Two, both required, because a table of zeros over an empty load is indistinguishable from a
 * table of zeros over a real grammar:
 *   1. the table must be non-empty AND must contain a node type this lane is known to emit
 *      (`fun_decl`), so the load is real;
 *   2. the DISTINCT count must be strictly smaller than the SLOT count, because the grammar is
 *      known to register duplicates — if they are equal, the API is not reporting slots and
 *      every "0 of N" below is measured against the wrong denominator.
 *
 * EXIT 0 measured · 1 a control did not fire · 2 the grammar is missing.
 */
import { Parser, Language } from "web-tree-sitter"
import * as path from "node:path"

const WASM = path.resolve("wasm/tree-sitter-erlang.wasm")

/** The probe sets the spec's five RULED rows name. Kept verbatim so the ruling and this file cannot drift. */
const PROBES: Record<string, string[]> = {
  extends: [
    "class_declaration", "interface_declaration", "trait_declaration", "inheritance_specifier",
    "extends_clause", "superclass", "subclass", "base_class_clause", "parent_class", "super",
    "inherit", "inherits", "is_a", "subtype", "extends",
  ],
  overrides: [
    "override", "override_specifier", "override_modifier", "virtual_specifier", "virtual",
    "redefinition", "redefine_declaration", "replaceable",
  ],
  decorates: [
    "decorator", "annotation", "attribute_decorator", "decorator_expression", "decorated_definition",
  ],
  renders: [
    "jsx_element", "jsx_self_closing_element", "jsx_opening_element", "render_statement", "render",
  ],
  mixes_in: [
    "mixin", "with_clause", "trait_use", "include_class", "mixin_declaration", "with_statement",
  ],
}

async function main(): Promise<void> {
  await Parser.init()
  const lang: any = await Language.load(WASM)

  const slots: number = lang.nodeTypeCount
  const named: string[] = []
  const anon: string[] = []
  for (let i = 0; i < slots; i++) {
    const t = String(lang.nodeTypeForId(i) ?? "")
    if (!t) continue
    const isNamed = typeof lang.nodeTypeIsNamed === "function" ? lang.nodeTypeIsNamed(i) : !t.startsWith("_")
    ;(isNamed ? named : anon).push(t)
  }
  const fieldCount: number = lang.fieldCount ?? 0
  const fields: string[] = []
  for (let i = 0; i < fieldCount; i++) {
    const f = lang.fieldNameForId?.(i)
    if (f) fields.push(String(f))
  }

  const namedDistinct = [...new Set(named)]
  const anonDistinct = [...new Set(anon)]
  const dupes = [...new Set(named.filter((x, i) => named.indexOf(x) !== i))]

  console.log("erlang grammar table — the pinned wasm's own declaration, enumerated")
  console.log(`  ${WASM}`)
  console.log("")
  console.log(`  slots (nodeTypeCount)        ${slots}`)
  console.log(`  named entries                ${named.length}`)
  console.log(`  named DISTINCT               ${namedDistinct.length}   <-- the denominator a ruling should cite`)
  console.log(`  anonymous entries            ${anon.length}`)
  console.log(`  anonymous DISTINCT           ${anonDistinct.length}`)
  console.log(`  field slots / distinct       ${fieldCount} / ${new Set(fields).size}`)
  console.log(`  names registered more than once: ${dupes.length ? dupes.join(", ") : "(none)"}`)
  console.log("")

  let controlFailures = 0
  if (named.length === 0 || !namedDistinct.includes("fun_decl")) {
    console.log("  CONTROL 1 DID NOT FIRE — the table is empty or lacks `fun_decl`, so the load is not real")
    controlFailures++
  }
  if (named.length === namedDistinct.length) {
    console.log("  CONTROL 2 DID NOT FIRE — entries equal distinct, so the API is not reporting slots and")
    console.log("    every \"0 of N\" below would be measured against the wrong denominator")
    controlFailures++
  }

  console.log("  THE FIVE RULED LABELS — probed against the DISTINCT named set AND the field set:")
  let anyHit = false
  for (const [label, list] of Object.entries(PROBES)) {
    const hits = list.filter((p) => namedDistinct.includes(p) || fields.includes(p))
    if (hits.length) anyHit = true
    console.log(`    ${label.padEnd(11)} probed ${String(list.length).padStart(2)}  hits ${hits.length ? hits.join(", ") : "0"}`)
  }

  // The near names each ruling ADJUDICATES rather than overlooks. Printed so a reader can see
  // the ruling looked at them instead of taking the absence on trust.
  console.log("")
  console.log("  THE NEAR NAMES THE RULINGS ADJUDICATE (present, and NOT the construct):")
  const near: Record<string, string[]> = {
    "overrides (binary SSR + macro-body guards)": namedDistinct.filter((x) => x.includes("replacement") || x.includes("ssr")),
    "renders (binary segment, not a component)": namedDistinct.filter((x) => x === "bin_element"),
    "mixes_in (the exception CLASS of try...catch)": namedDistinct.filter((x) => x === "try_class"),
    "decorates (attributes are compile-time metadata)": namedDistinct.filter((x) => x.endsWith("_attribute")),
  }
  for (const [k, v] of Object.entries(near)) {
    console.log(`    ${k}: ${v.length ? v.join(", ") : "(none present)"}`)
  }

  console.log("")
  if (controlFailures > 0) {
    console.log(`CONTROL FAILURE — ${controlFailures} control(s) did not fire; this is not a measurement`)
    process.exit(1)
  }
  if (anyHit) {
    console.log("NOTE — at least one probe sets a hit. Per-label, a hit is NOT automatically a defeat:")
    console.log("  `element` is a FIELD name (a binary segment's type) and `bin_element` is a binary")
    console.log("  segment, which is why the renders ruling adjudicates it rather than ignoring it.")
    console.log("  Read each label's own ruling in script/m14/spec/erlang-completeness.json.")
  }
  console.log("MEASURED — the enumeration is real and both controls fired.")
  process.exit(0)
}

await main()

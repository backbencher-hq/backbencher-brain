/**
 * GO `__byKind` WRITER — clause 6, all 14 kinds, from the DECLARATION'S OWN `types` block.
 *
 * WHY THIS FILE EXISTS. R157 records go as OPEN at `__byKind` = 0 of 14: its clause 3 price was
 * deferred behind the whole-population OOM (R156), and while it waited, clause 6 was silent — the
 * exact state clause 6 exists to remove ("a lane may not be silent about a kind"). The claim this
 * round needed first is the CHEAP one: every kind's edge count is already tracked in
 * `incoming-declaration.json` → `types[k].edges`, derived from the merged 51-slice arm. No corpus run
 * is required to answer "how many edges does this kind have", so this step does not wait for one.
 *
 * WHAT IT REFUSES TO DO, and each refusal is a check that runs on every invocation:
 *   1. It REFUSES to write a `count` that is not the declaration's own `types[k]` figure — every
 *      number is read, re-summed, and reconciled against `meta.closure` before a byte is written.
 *   2. It REFUSES to write a `population` string that claims a fingerprint this file did not measure.
 *      The population carried here is the WHOLE-POPULATION arm's own string (`meta.population`),
 *      because that IS where the counts came from; the per-kind entries say so, and no entry is
 *      fingerprinted with a bounded run's string.
 *   3. It REFUSES a `notExpressible` verdict that the GRAMMAR REFUTER refutes. `go-vocab-probe.ts`
 *      is run as a child process and its verdict is authoritative — the candidate list is not
 *      re-spelled here (R134: a re-implemented classifier invents work; a re-implemented refuter
 *      would invent verdicts).
 *   4. It REFUSES `count: 0` as an implication. A zero must be RULED — `produced` (a measured zero
 *      that is an emission gap) or `notExpressible` (with a reason AND a run falsifier). R150's rule,
 *      applied mechanically: a zero with no verdict is refused.
 *
 * THE SOURCE OF TRUTH FOR EVERY DIFFERENT KIND. `types[k].edges` is the count. The `reason` is written
 * from the lane's own evidence pages (`GO-R5`, `GO-R6`, `GO-R7`, `GO-R8`, `GO-R9`) and from the
 * analyzer's emission sites, and every one of those sites is NAMED so a reader can check it.
 *
 * Usage:
 *   bun run script/m14/go-bykind.ts --check     # reconcile, print the table, write nothing
 *   bun run script/m14/go-bykind.ts --write     # reconcile, then write causeRulings.__byKind
 *
 * It exits non-zero on ANY reconciliation failure and writes nothing in that case. The write is
 * atomic: the file is re-read, the new `causeRulings` object is composed, and the whole declaration is
 * replaced only after the reconciliation has already passed.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { execFileSync } from "node:child_process"

const DECL = "validation/m14/instruments/go/incoming-declaration.json"
const PROBE = "validation/m14/go/go-vocab-probe.ts"
const WRITE = process.argv.includes("--write")

/** The 14 syntactic kinds, in the order the gate's enum resolves them. Restated here ONLY because
 *  this script must run without importing the gate's 5,000-line module graph; `__byKind` is keyed by
 *  name, so the order is presentational. */
const KINDS = [
  "calls", "uses", "contains", "imports", "references", "exports", "extends", "implements",
  "overrides", "instantiates", "decorates", "renders", "mixes_in", "part_of",
]

const declaration = JSON.parse(readFileSync(DECL, "utf8"))
const problems: string[] = []

// ── the population string this file is allowed to carry ──────────────────────────────────────────
// THIS IS THE WHOLE-POPULATION STRING, and it is honest: the counts in `types` come from the merged
// 51-slice arm over 50,589 files. It is NOT a bounded run's fingerprint, and no entry here claims one.
const WHOLE_POPULATION = String(declaration?.population ?? "")
if (!WHOLE_POPULATION || !/^parsed=\d+\/\d+ admitted=\d+/.test(WHOLE_POPULATION)) {
  problems.push(`the declaration carries no readable whole-population string (${JSON.stringify(declaration?.population ?? null)}) — a count with no population is a number, not a measurement`)
}

// ── reconcile the per-kind counts against the closure before using any of them ───────────────────
const closure = declaration?.closure ?? {}
const types = declaration?.types ?? {}
const sum = (f: (v: any) => number) => KINDS.reduce((a, k) => a + f(types[k] ?? {}), 0)
const edgesSum = sum((v) => Number(v.edges ?? 0))
if (edgesSum !== Number(closure.edges)) {
  problems.push(`the 14 per-kind edge counts sum to ${edgesSum} and meta.closure.edges is ${closure.edges} — the table this file is about to key does not describe the arm it names`)
}
const resolvedSum = sum((v) => Number(v.resolved ?? 0))
if (resolvedSum !== Number(closure.resolved)) {
  problems.push(`the 14 resolved counts sum to ${resolvedSum} and meta.closure.resolved is ${closure.resolved} — a per-kind resolved column that does not add up is not a transcription`)
}
// R152/R153: this lane's `types[k].otherUnresolved` does NOT fold bindOK in (go's bindOK is 0), so the
// residual is read from `unresolved` alone and the identity is asserted rather than assumed.
const unresolvedSum = sum((v) => Number(v.otherUnresolved ?? 0))
const ambSum = sum((v) => Number(v.ambiguous ?? 0))
if (ambSum !== Number(closure.ambDecl)) {
  problems.push(`the 14 ambiguous counts sum to ${ambSum} and meta.closure.ambDecl is ${closure.ambDecl}`)
}
if (unresolvedSum + ambSum !== Number(closure.unresolved) + Number(closure.ambDecl) + Number(closure.bindOK)) {
  problems.push(`per-kind ambiguous+otherUnresolved = ${ambSum + unresolvedSum} but the closure's ambDecl+unresolved+bindOK = ${Number(closure.unresolved) + Number(closure.ambDecl) + Number(closure.bindOK)}`)
}
if (Number(closure.bindOK) !== 0) {
  problems.push(`meta.closure.bindOK is ${closure.bindOK} and this file assumes 0 — the residual arithmetic above would be wrong`)
}

// ── the grammar refuter, RUN rather than re-spelled ──────────────────────────────────────────────
// R134: "join against the gate's own classifier, never a re-implemented one". The refuter is the same
// class of authority for clause 6, so it is executed and its JSON is read. A refuter that cannot be
// read is UNCHECKED, which is reported as a failure to disclose rather than a pass.
let vocab: { nodeTypeCount: number; kinds: Record<string, { refuted: boolean; hits: string[] }> } | null = null
try {
  const out = execFileSync("bun", ["run", PROBE, "--json"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  const json = out.slice(out.indexOf("{"))
  vocab = JSON.parse(json)
} catch (e) {
  problems.push(`the grammar refuter (${PROBE} --json) could not be run (${(e as Error).message}) — a \`notExpressible\` verdict written without it is a claim written blind`)
}
const refuted = (kind: string): boolean | undefined => (vocab ? vocab.kinds[kind]?.refuted : undefined)

// ── the rulings ─────────────────────────────────────────────────────────────────────────────────
/**
 * One entry per kind. `kind` fields are FACTS ABOUT THIS LANE, each traceable to a file in this
 * checkout; the `reason` names the emission site so a reader can check the row exists rather than
 * taking the sentence. Every non-zero kind is `produced` and needs no falsifier (the gate only
 * requires one for `notExpressible` and for clause-3 causes) — but one is written anyway, because a
 * count that no run could contradict is the thing this programme keeps finding.
 */
type KindSpec = {
  mechanism: string
  /** the count's own falsifier: the run and the thing it would have to report */
  falsifier: { run: string; wouldFail: string }
  /** for a zero: which zero this is */
  zero?: "gap" | "inexpressible" | "none"
  zeroReason?: string
}

const SITES: Record<string, KindSpec> = {
  calls: {
    mechanism:
      "`call_expression` — the callee leaf, published as `go_function_call` (`real-go-analyzer.ts:4181`), `go_package_scope_call` when the callee is a package-level name (:4319, :4404), plus the `go_goroutine` (:4650) and `go_defer` (:4740) forms, which are calls under a keyword. Go is call-dense and every `pkg.Fn()` is one, so this is the largest non-`uses` kind.",
    falsifier: {
      run: "BB_CORPUS_ROOT=$HOME/bb_tests/repositories npx tsx script/m14/incoming-gate.ts go go 0",
      wouldFail: "TABLE 1's `calls` row reports an edge count other than this one over this population, OR the `go_function_call`/`go_package_scope_call` emission sites are removed and the count does not fall",
    },
  },
  uses: {
    mechanism:
      "member READS — `go_selector_use` (`:5601`) and `identifier_usage` (`:5505`). Assignment targets, call callees and call receivers are excluded, so a read is only ever a read. The largest kind on this arm.",
    falsifier: {
      run: "BB_CORPUS_ROOT=$HOME/bb_tests/repositories npx tsx script/m14/incoming-gate.ts go go 0",
      wouldFail: "TABLE 1's `uses` row reports an edge count other than this one over this population, OR the two emission sites are removed and the count does not fall",
    },
  },
  contains: {
    mechanism:
      "one edge per member per container, from `ownerName` over the symbols in one pass — `:3131`. It is the only kind on this arm that resolves 100% BY CONSTRUCTION: a container's member is declared in the same file, so the key space always holds it (`resolved == edges`). Its `collRes` (463,112) is the subset of those resolved under the own-file tie-break with more than one declaration in scope, and is reported BESIDE `resolved`, never added.",
    falsifier: {
      run: "BB_CORPUS_ROOT=$HOME/bb_tests/repositories npx tsx script/m14/incoming-gate.ts go go 0",
      wouldFail: "`contains` reports resolved < edges, OR an edge count other than this one — the kind's resolution is structural, so any non-resolution is a broken emitter, not a corpus fact",
    },
  },
  imports: {
    mechanism:
      "`import_spec` → the module path as written (`:775`, `go_import_spec`). This is the kind whose wall is a PRICE and not a fix: `:742` publishes `target: imp.module`, a Go MODULE PATH, and the gate resolves against SYMBOL NAMES. Round 5 measured 376 such rows and found the retarget is LAUNDERING — it moves walls between classes and resolves nothing (see GO-R5 §JOB 1 and the separator class in GO-R9 §2).",
    falsifier: {
      run: "BB_CORPUS_ROOT=$HOME/bb_tests/repositories npx tsx script/m14/incoming-gate.ts go go 0",
      wouldFail: "TABLE 1's `imports` row reports an edge count other than this one, OR a module-path target is answered by a declaration (the separator control in GO-R9 §2 counts those and must read 0)",
    },
  },
  references: {
    mechanism:
      "type-position references — `declared_type` / `return_type` / `go_type_argument` (`:5049`), spliced onto the qualified tier at `:1087`. A type NAMED in an annotation or an expression, not called and not read.",
    falsifier: {
      run: "BB_CORPUS_ROOT=$HOME/bb_tests/repositories npx tsx script/m14/incoming-gate.ts go go 0",
      wouldFail: "TABLE 1's `references` row reports an edge count other than this one, OR the `go_type_argument` site is removed and the count does not fall",
    },
  },
  exports: {
    mechanism:
      "Go's export rule, made syntactic: an identifier whose first character is upper-case (`unicode.IsUpper`) is exported from its package (" +
      "the language specification, Declarations and scope). One row per exported declaration, `go_exported_identifier` (`:917`). Resolves 100% BY CONSTRUCTION — the target is the declaration itself.",
    falsifier: {
      run: "BB_CORPUS_ROOT=$HOME/bb_tests/repositories npx tsx script/m14/incoming-gate.ts go go 0",
      wouldFail: "`exports` reports resolved < edges, OR an edge count other than this one, OR a lower-case identifier is found carrying an export row (the rule is case-only and refutes itself immediately)",
    },
  },
  extends: {
    mechanism:
      "INTERFACE EMBEDDING only — `go_interface_embedding` (`:3468`). Under the contract, an interface embedding another interface is method-set INCLUSION with no implementation composed, which is `extends`; struct embedding is the other half and is `mixes_in` (see the embedding split in GO-R9 §3's note). All resolved.",
    falsifier: {
      run: "BB_CORPUS_ROOT=$HOME/bb_tests/repositories npx tsx script/m14/incoming-gate.ts go go 0",
      wouldFail: "TABLE 1's `extends` row reports an edge count other than this one, OR a STRUCT embedding row appears under `extends` (the halves are contractually split and the fixture `go/embedding-halves` pins it)",
    },
  },
  implements: {
    mechanism:
      "`go_interface_implementation` (`:3920`, `:3937`) — a type whose method set covers an interface's, derived from the parsed declarations. Go's satisfaction is STRUCTURAL (no `implements` keyword at all), so this is the kind Go expresses least directly and the one this lane emits most conservatively.",
    falsifier: {
      run: "BB_CORPUS_ROOT=$HOME/bb_tests/repositories npx tsx script/m14/incoming-gate.ts go go 0",
      wouldFail: "an `implements` row references a type whose method set does NOT cover the interface, OR an edge count other than this one — Go has no `implements` syntax, so a row is a derived claim and every one is checkable against the declarations",
    },
  },
  overrides: {
    mechanism:
      "Go method PROMOTION SHADOWING — a type that declares a method whose name is also promoted from an embedded type OVERRIDES the promoted one by the language's own depth rule (the shallowest method wins; spec, Selectors). `go_method_promotion_shadowing` (`:3318`), emitted at `:3312`. These 1,001 rows resolve to NOTHING, and that is recorded as its own cause rather than left as a silent zero: the promoted method's declaring file is outside the emitted row's scope, so the projection carries a qualified owner string the store never binds.",
    falsifier: {
      run: "BB_CORPUS_ROOT=$HOME/bb_tests/repositories npx tsx script/m14/incoming-gate.ts go go 0",
      wouldFail: "an `overrides` row whose two methods are NOT in a promotion relation (same name on a type whose embedded types do not carry it), or a resolved `overrides` row appearing without the store learning the qualified-owner key",
    },
  },
  instantiates: {
    mechanism:
      "composite-literal CONSTRUCTION — `go_composite_literal_construction` (`:4586`), `go_instantiation` (`:4223`) and `go_package_scope_instantiation` (`:4443`). Go has no `new` keyword that the parser can key on (the builtin `new(T)` is a CALL), so a composite literal is the syntax that names a type and produces a value; a generic instantiation names a type as a type argument.",
    falsifier: {
      run: "BB_CORPUS_ROOT=$HOME/bb_tests/repositories npx tsx script/m14/incoming-gate.ts go go 0",
      wouldFail: "TABLE 1's `instantiates` row reports an edge count other than this one, OR a composite literal whose type is a BASIC type (`[]int{}`) produces a row — basic types are not declarations and the emitter excludes them",
    },
  },
  decorates: {
    mechanism: "",
    zero: "inexpressible",
    zeroReason:
      "MEASURED ZERO, and UNREFUTED — never \"proven\". The grammar refuter, run over this checkout's live tree-sitter-go vocabulary (216 node type ids, 211 distinct lowercased names), finds NO candidate among the gate's `decorates` list (`decorator`, `annotation`, `attribute`, `directive`): every one of the four reads `exact=N substring=0`, so the probe prints `names matching any candidate: 0` with a denominator. A `false` from that refuter is a FLOOR and not a certificate — a node list can refute \"this language cannot say X\" and can never prove it — so the verdict is stated as UNREFUTED. Go's nearest primitive for the job is a COMMENT directive (`//go:build`, `//go:embed`, `//go:noinline`), which is a line comment, carries no applied callable, and drives the toolchain rather than symbol resolution; struct TAGS (`json:\"name\"`) are the other candidate and are string literals inside a field declaration. There is therefore no construct whose target is a callable applied to a declaration, which is what `decorates` means.",
    falsifier: {
      run: "bun run validation/m14/go/go-vocab-probe.ts — then npx tsx script/m14/incoming-gate.ts go go 0",
      wouldFail: "a `decorates` edge appears in TABLE 1, OR the vocabulary is re-measured and a node name matching one of [decorator, annotation, attribute, directive] appears (which would REFUTE the inexpressibility claim and make this verdict wrong — the probe exits 2 rather than printing a clean vocabulary if the grammar cannot be read)",
    },
  },
  renders: {
    mechanism:
      "the TEMPLATE-EXECUTION render host — `go_template_render` (`:3613`). Source = the symbol whose body executes an `html/template`; target = a PUBLISHED package-level template symbol. The row is gated on the `html/template` IMPORT and the constructor qualifier is resolved to that import's own local name, so `text/template` (the measured impostor class — 144 importing files, almost all generators) cannot produce a row, and locals, parameters, fields, call results, expression receivers and name STRINGS are excluded BY CONSTRUCTION. 11 rows.",
    falsifier: {
      run: "BB_CORPUS_ROOT=$HOME/bb_tests/repositories npx tsx script/m14/incoming-gate.ts go go 0",
      wouldFail: "a `renders` row whose source imports `text/template` and not `html/template`, OR an edge count other than this one — the fixture `go/renders-template-execution` forbids the impostor classes by name",
    },
  },
  mixes_in: {
    mechanism:
      "STRUCT EMBEDDING — `go_struct_embedding` (`:3421`). Under the contract this is `mixes_in` and not `extends`: the struct composes the embedded type's IMPLEMENTATION with no declared supertype, which is exactly composition-by-embedding. Under the old contract it was 1:1 RELABELLED from `extends` (same source/target/line, confidence 0.8, `metadata.relationshipType` still `go_struct_embedding`), and the construct-side delta is reconciled by the generator rather than rounded. All 13,477 resolve.",
    falsifier: {
      run: "BB_CORPUS_ROOT=$HOME/bb_tests/repositories npx tsx script/m14/incoming-gate.ts go go 0",
      wouldFail: "an INTERFACE embedding row appears under `mixes_in` (the halves are split), OR the construct-site reconciliation in the declaration stops closing, OR an edge count other than this one",
    },
  },
  part_of: {
    mechanism: "",
    zero: "gap",
    zeroReason:
      "MEASURED ZERO, and a PRICED GAP — NOT an inexpressibility claim. The grammar refuter FIRES on this kind: the vocabulary carries `package_clause`, `package_identifier` and `source_file`, so `notExpressible` is REFUTED mechanically and cannot be stated. And the claim would be FALSE besides: a Go file belongs to exactly one package, declared by its own `package` clause at the top of the file — that is `part_of` in the plainest sense, and the vocabulary carries the node that spells it. Round 7 re-priced this kind against the real rule with the own-file tie-break ON and measured 361 of 361 resolving (351 without it): a file declares its own package clause IN ITSELF, so the edge is own-file-declared by construction. Both earlier beliefs are therefore withdrawn — not-expressible is false, and expensive is also false. What remains is an unmet COVERAGE OBLIGATION: the analyzer emits no row, which is an emission gap and is recorded as a measured zero rather than an exclusion.",
    falsifier: {
      run: "BB_CORPUS_ROOT=$HOME/bb_tests/repositories npx tsx script/m14/incoming-gate.ts go go 0 — then validation/m14/go/go-r7-partof-control.ts",
      wouldFail: "a `part_of` edge appears in TABLE 1 on this population (that CLOSES the gap and makes this ruling stale), OR a grammar re-measurement where the `part_of` candidate list hits nothing (which would make the OTHER ruling statable)",
    },
  },
}

// The `renders` mechanism text above is a plain string; the template literal below is deliberately NOT
// used there so a `${...}` in prose cannot silently interpolate.

for (const kind of KINDS) {
  if (!(kind in SITES)) problems.push(`no ruling spec for kind "${kind}" — clause 6 would receive 13 of 14`)
  const t = types[kind]
  if (!t) { problems.push(`the declaration has no \`types["${kind}"]\` block`); continue }
  if (Number(t.edges) === 0 && SITES[kind]?.zero === undefined) {
    problems.push(`kind "${kind}" holds 0 edges and carries no zero-verdict — a count of 0 must be RULED (R150), not implied`)
  }
  if (SITES[kind]?.zero === "inexpressible" && refuted(kind) === true) {
    problems.push(`kind "${kind}" is ruled notExpressible and the GRAMMAR REFUTER refutes it — the vocabulary carries a candidate node for it`)
  }
  // ★ THIS CHECK WAS MISSING AND A PERTURBATION FOUND IT. The first version of this file reconciled
  //   only the SUMS, so setting `decorates` to 7 while raising `closure.edges` by 7 passed clean —
  //   the arithmetic still closed and the verdict still said `notExpressible` over seven edges, which
  //   is the self-contradiction the gate itself refuses. A zero-verdict is a claim about the COUNT,
  //   so it is checked against the count directly rather than through a total that can absorb it.
  if (SITES[kind]?.zero !== undefined && Number(t.edges) !== 0) {
    problems.push(
      `kind "${kind}" carries a zero-verdict (${SITES[kind]!.zero}) but the declaration reads ${t.edges} edge(s) — ` +
      `a kind ruled "the analyzer emits none" (gap) or "the language cannot say it" (notExpressible) cannot hold a non-zero count, ` +
      `and the gate refuses a PRODUCED-and-NOT-EXPRESSIBLE kind for the same reason`,
    )
  }
  if (SITES[kind]?.zero === undefined && Number(t.edges) === 0) {
    problems.push(`kind "${kind}" holds 0 edges with no zero-verdict — R150: a zero must be RULED, never implied`)
  }
  if (SITES[kind]?.zero === "gap" && refuted(kind) === false) {
    problems.push(`kind "${kind}" is ruled a produced-zero GAP while the refuter finds no candidate — that is an UNREFUTED absence, which is a different claim and must be stated as one`)
  }
  if (SITES[kind] && ["calls","uses","contains","imports","references","exports","extends","implements","overrides","instantiates","renders","mixes_in"].includes(kind) && Number(t.edges) === 0) {
    problems.push(`kind "${kind}" is documented as emitted with a non-zero count but the declaration reads ${t.edges}`)
  }
}

if (problems.length > 0) {
  console.error("REFUSED — the __byKind table cannot be derived:")
  for (const p of problems.slice(0, 20)) console.error(`  · ${p}`)
  process.exit(3)
}

// ── compose ─────────────────────────────────────────────────────────────────────────────────────
const byKind: Record<string, any> = {}
for (const kind of KINDS) {
  const t = types[kind]
  const spec = SITES[kind]!
  const count = Number(t.edges)
  const entry: any = {
    count,
    population: WHOLE_POPULATION,
    source: "validation/m14/instruments/go/incoming-declaration.json → types." + kind + ".edges (transcribed from the merged 51-slice arm; re-summed against meta.closure by script/m14/go-bykind.ts before writing)",
    expressibility: {
      verdict: spec.zero === "inexpressible" ? "notExpressible" : "produced",
      reason:
        count > 0
          ? `MEASURED NON-ZERO on this arm: ${count} edge(s) of this kind. ${spec.mechanism}`
          : spec.zeroReason,
      falsifier: spec.falsifier,
    },
    falsifier: spec.falsifier,
  }
  if (count === 0 && spec.zero === "gap") {
    entry.expressibility.gap = true
    entry.expressibility.gapNote =
      "A PRODUCED-ZERO GAP. The kind is expressible and the analyzer emits none: this is an emission obligation with a measured price, not an absence claim and not a cost refusal."
  }
  if (count === 0 && spec.zero === "inexpressible") {
    entry.expressibility.refuterFloor =
      "UNREFUTED, NOT PROVEN. The grammar vocabulary is a list of node names: it can REFUTE an inexpressibility claim and can never establish one. This verdict is the floor, and it is reported as a floor."
  }
  byKind[kind] = entry
}

const nextRulings = { ...(declaration.causeRulings ?? {}), __byKind: byKind }

// ── report ─────────────────────────────────────────────────────────────────────────────────────
console.log(`GO __byKind — ${KINDS.length} kinds, population: ${WHOLE_POPULATION}`)
console.log(`reconciled: Σedges=${edgesSum} (= closure ${closure.edges}) · Σresolved=${resolvedSum} (= ${closure.resolved}) · Σamb=${ambSum} + ΣotherUnresolved=${unresolvedSum} = ${ambSum + unresolvedSum}`)
console.log(`grammar refuter: ${vocab ? `${vocab.nodeTypeCount} node type ids read; ${KINDS.filter((k) => refuted(k)).length} kinds REFUTED` : "UNREAD — UNCHECKED"}`)
console.log("")
console.log("kind          count      verdict          refuter")
for (const kind of KINDS) {
  const e = byKind[kind]
  console.log(
    `${kind.padEnd(13)} ${String(e.count).padStart(9)}  ${e.expressibility.verdict.padEnd(16)} ${refuted(kind) ? "REFUTED (expressible)" : "unrefuted"}`,
  )
}

if (WRITE) {
  // ★ SURGICAL WRITE, NOT A RE-SERIALISATION. `JSON.stringify` of the whole declaration re-escapes
  //   every `\u00b7` (the fleet's cause-key capsel) and `\u2014` already in the file, so a 278-line
  //   insertion arrived as a 500-line diff that hid the change among pure escapes. The two encodings
  //   are semantically identical and the diff is not: a reader must be able to see WHAT changed. So
  //   the new `__byKind` block is spliced under the existing `causeRulings` key and every other byte
  //   of the file is preserved exactly. Refuses to splice twice.
  const text = readFileSync(DECL, "utf8")
  const anchor = /^(\s*)"causeRulings": \{/m.exec(text)
  if (!anchor) {
    console.error(`REFUSED — ${DECL} carries no "causeRulings" object to splice __byKind into`)
    process.exit(3)
  }
  if (/"__byKind":/.test(text)) {
    // re-writing must be idempotent: replace the existing block rather than stacking a second one
    const start = text.indexOf('"__byKind":')
    const keyLineStart = text.lastIndexOf("\n", text.lastIndexOf('"', start) - 1)
    // find the end of the __byKind object by brace matching from its opening brace
    const braceStart = text.indexOf("{", text.indexOf('"__byKind":'))
    let depth = 0
    let end = -1
    for (let i = braceStart; i < text.length; i++) {
      if (text[i] === "{") depth++
      else if (text[i] === "}") { depth--; if (depth === 0) { end = i + 1; break } }
    }
    if (end < 0) { console.error("REFUSED — the existing __byKind block does not close"); process.exit(3) }
    // drop the trailing comma that preceded the old block too, then re-splice cleanly
    let head = text.slice(0, keyLineStart)
    head = head.replace(/,\s*$/, "")
    const tail = text.slice(end).replace(/^\s*,?/, "")
    const spliced = head + ",\n    " + blockBody(tail) + tail
    writeFileSync(DECL, spliced)
  } else {
    const indent = anchor[1]
    const at = anchor.index + anchor[0].length
    const spliced = text.slice(0, at) + "\n" + indent + "  " + blockBody(text.slice(at)) + text.slice(at)
    writeFileSync(DECL, spliced)
  }
  console.log("")
  console.log(`WROTE ${DECL} — causeRulings.__byKind with ${Object.keys(byKind).length} kinds (spliced; every other byte preserved)`)
} else {
  console.log("")
  console.log("(dry run — pass --write to record it)")
}

/**
 * The `__byKind` entry as indented JSON, WITHOUT its enclosing braces, followed by the comma that
 * separates it from the sibling causes. `rest` is the remaining text after the insertion point and is
 * used only to decide whether a trailing comma is needed.
 */
function blockBody(rest: string): string {
  const body = JSON.stringify(byKind, null, 2).slice(1, -1) // drop the outer { }
  // JSON.stringify with indent 2 indents the inner keys by 2 from column 0; re-indent to sit under
  // `causeRulings` (4 spaces) with the key itself at 4.
  const reindented = body
    .split("\n")
    .map((l, i) => (i === 0 ? l : "  " + l))
    .join("\n")
  const needsComma = rest.trimStart().startsWith(",") ? "" : ","
  return `"__byKind": {${reindented}\n    }${needsComma}`
}

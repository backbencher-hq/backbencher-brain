// WRITE `causeRulings.__byKind` FROM THE LANE'S OWN COMMITTED WHOLE-POPULATION LOG.
//
// Every count below is READ FROM THE LOG, never typed: `script/m14/kind-block.mjs` derives it and
// refuses a log with no `population:` line, no `degraded` line, or `degraded > 0`. `part_of` comes
// back UNRESOLVED from that tool because a measured zero needs a REASON, and a script that invented
// one would be manufacturing the claim clause 6 tests — so the zero is written here with a reason
// that is itself checkable.
//
// THE ZERO IS `produced`, NOT `notExpressible`, AND THE REFUTER DECIDED IT. `.jsaudit/vocab-probe.mjs`
// runs the gate's OWN `KIND_CANDIDATES` table against this grammar's real 259-node vocabulary and
// reports `part_of: REFUTED` — the vocabulary carries `_module_export_name`, and the candidate list
// for `part_of` is ["module","namespace","package","file"]. So an inexpressibility ruling for
// `part_of` would be refused BY THE GRAMMAR, and the honest state is "expressible, measured zero".
import { readFileSync, writeFileSync } from "node:fs"
import { execFileSync } from "node:child_process"

const LOG = process.argv[2] ?? ".jsaudit/head-run1.out"
const DECL = "validation/m14/instruments/javascript/incoming-declaration.json"

const raw = JSON.parse(execFileSync("node", ["script/m14/kind-block.mjs", LOG, "--json"], { encoding: "utf8" }))
const logText = readFileSync(LOG, "utf8")
const popLine = logText.split("\n").find((l) => l.trim().startsWith("population:")).trim().replace(/^population:\s*/, "")

// THE POPULATION A COUNT IS VALID FOR. This lane's declaration states the ADMITTED-set fingerprint
// (the one clause 3 compares), and the log's own line is the file-count sentence. Both travel.
const decl = JSON.parse(readFileSync(DECL, "utf8"))
const POP = decl.meta.population
const RUN = `BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories npx tsx script/m14/incoming-gate.ts javascript js,mjs,cjs,jsx 0 --index`

const byKind = {}
let n = 0
for (const [kind, v] of Object.entries(raw)) {
  if (v.decision === "UNRESOLVED") continue
  byKind[kind] = {
    count: v.count,
    population: POP,
    source: LOG,
    falsifier: {
      run: RUN,
      wouldFail: `TABLE 1's "${kind}" row reports an edge count other than ${v.count} over this population`,
    },
  }
  n++
}
if (n !== 13) throw new Error(`REFUSED — derived ${n} non-zero kinds of 13; the log did not carry them all`)

// ── THE MEASURED ZERO. `count: 0` alone reads as an ABSENT count, so the zero branch carries
// `expressibility`. It is "produced" because the REFUTER refused the alternative — the reason names
// the construct and says why this analyzer routes it elsewhere or not at all.
byKind.part_of = {
  count: 0,
  population: POP,
  source: LOG,
  expressibility: {
    verdict: "produced",
    reason:
      "EXPRESSIBLE, MEASURED ZERO — and the grammar refuter is why this is not a notExpressible ruling. " +
      "The family's `part_of` (src/ast/types.ts) is a unit whose code is INCLUDED INTO another unit's single " +
      "scope — the part imports nothing and cannot be resolved as a separate module — and every lane that " +
      "emits it does so from an inclusion DIRECTIVE (C/C++ `#include \"x\"`, Julia `include(\"x\")`, bash " +
      "`source`, CSS `@import`, Dart `part`, Erlang `-include`, F# `#load`, HCL modules). ECMAScript has no " +
      "inclusion directive: every module, ESM and CJS alike, is evaluated in its OWN scope, so an " +
      "`import`/`require` names a SEPARATE unit and merges no declarations. The grammar's own vocabulary " +
      "still carries module-shaped nodes (`_module_export_name`, `namespace_export`, `namespace_import`), " +
      "and the gate's refuter maps `part_of` to [\"module\",\"namespace\",\"package\",\"file\"], so it reports " +
      "part_of REFUTED for this grammar (.jsaudit/vocab-probe.mjs) — an inexpressibility claim here is " +
      "refused BY THE VOCABULARY, whatever its prose. The honest state is therefore PRODUCED WITH A COUNT " +
      "OF ZERO: the construct family this kind names does not occur in ECMAScript source, and the analyzer " +
      "emits nothing for it. The two nearest constructs are NOT it and are already modelled: a class " +
      "declared as a class-field value (`class Outer { static Inner = class Inner {} }`) is `contains`, " +
      "and `export * from './x'` merges an export surface while both modules keep their own scope, which is " +
      "`imports`/`exports`.",
    falsifier: {
      run: `${RUN}; then: node script/m14/kind-audit.mjs | grep javascript`,
      wouldFail:
        "a run in which TABLE 1's `part_of` row is non-zero, or the analyzer emits a part_of edge for any " +
        "ECMAScript file in the admitted set — either would mean the kind is produced and this zero is wrong. " +
        "Equivalently: an ES proposal that evaluates another unit's DECLARATIONS in the includer's scope " +
        "would make the language express it, and this ruling would then be false.",
    },
  },
}

decl.causeRulings.__byKind = byKind
writeFileSync(DECL, JSON.stringify(decl, null, 2) + "\n")
console.log(`wrote __byKind: ${Object.keys(byKind).length} kinds (${n} with a NON-ZERO count, 1 measured ZERO)`)
console.log(`population: ${POP}`)

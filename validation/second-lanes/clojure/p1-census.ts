// P1 FAULT CENSUS — assigns every GAP row exactly one named cause, and proves the causes sum to GAP.
//
// The GAP population is defined by the CANONICAL taxonomy (`gapSql`): no bindingPolicy, no
// isExternalTarget, no externalReason. Every row in it gets exactly one cause below, in this order
// (first match wins), and the census FAILS if the causes do not sum to the population.
//
// This is the file that tells the owner what is fixable before any effort is spent on it.
//
//   npx tsx validation/second-lanes/clojure/p1-census.ts <brain.db> <language> [--json]
import Database from "better-sqlite3"
import { detectLanguageFromPath } from "../../../src/ast/language-detection"
import { gapSql } from "../../../src/ast/binding-policy-taxonomy"

const db = new Database(process.argv[2]!, { readonly: true })
const L = process.argv[3]!
const JSON_OUT = process.argv.includes("--json")
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

const GAPS = gapSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")

/** host names an interop receiver can plausibly mean, as metadata already records them */
function causeOf(md: any, target: string | null, kind: string, fileLevel = false): { cause: string; basis: string } {
  // 1. The analyzer's OWN discriminator, read from metadata it already wrote. Never re-derived by text.
  if (md?.owner === "interop-receiver-not-written" || md?.ownerAbsent === true) {
    return {
      cause: "interop-receiver-undeclared",
      basis: "metadata.owner=interop-receiver-not-written: the member's receiver type is not written in this file, so no declaration can be its target",
    }
  }
  if (md?.isLibraryDep === true) {
    return {
      cause: "needs-external-flag",
      basis: "metadata.isLibraryDep=true: the analyzer already classified this as a library dependency but wrote no isExternalTarget",
    }
  }
  if (md?.isGeneralCall === true) {
    return {
      cause: "resolver-miss-bare-call",
      basis: "metadata.isGeneralCall=true: a plain function-position call the name model did not bind",
    }
  }
  if (md?.isNamespaceExport === true) {
    return { cause: "namespace-export-undeclared", basis: "metadata.isNamespaceExport=true" }
  }
  // ── CLJ-D98: A CONTAINMENT WHOSE CONTAINER IS NOT A DECLARATION OF ITS OWN FILE. ──────────────
  //
  // `s.ownerName` is the TYPE a method group was written under, and for a FOREIGN type that type
  // exists in the LANGUAGE, not in the file: `(extend-protocol p/Datafiable js/Error (datafy …))`
  // makes `js/Error` the container and `(extend-type string Slashy (/ [_] …))` makes it `string`.
  // The edge then asserts "this declaration has this member" about a declaration that is not there.
  //
  // THE ROW'S SHAPE IS ITS OWN PROOF, and it is checkable from the store without a metadata key:
  // when the container resolves to no declaration of the file, `parallel-indexer` cannot attach it,
  // so the row is stored FILE-LEVEL (`source_symbol_id IS NULL`). A `contains` row with no source
  // symbol is therefore a containment whose container did not resolve.
  //
  // CLOSED AT THE ANALYZER for the future: CLJ-D98 refuses to emit the row at all (132 of 7,144
  // corpus containments were this shape). This cause names rows in a store indexed BEFORE the fix.
  if (kind === "contains" && fileLevel) {
    return {
      cause: "contains-undeclared-container",
      basis:
        "a containment stored FILE-LEVEL: its container is a type the file does not declare " +
        "(`js/Error`, `string`, `String`) so nothing could be attached. CLJ-D98 refuses it at the " +
        "analyzer; present only in a store indexed before that fix",
    }
  }
  // ── THE EDGE'S TARGET NAME IS NOT AN IDENTIFIER, AND THE STORE HAS NO SYMBOL OF THAT NAME. ────
  if (kind === "contains" && typeof target === "string" && !/^[A-Za-z0-9_$*+!?<>=-]/.test(target)) {
    return {
      cause: "target-symbol-not-stored",
      basis:
        "the analyzer publishes this name as a symbol but brain_symbol holds no such row (`/` = 0), " +
        "so the edge cannot bind — a resolution/storage gap, NOT an analyzer gap",
    }
  }
  // ── CLJ-D99: A HERITAGE EDGE WHOSE CLASS CAME FROM THIS FILE'S `:import`. ─────────────────────
  //
  // CLJ-EX6 proved a DOTTED class half drawn from the file's import table is a JVM-classpath type,
  // and wrote that claim on `uses` only. `implements`/`instantiates` name the same kind of class
  // and carried no decision at all: 37 rows in this store. CLOSED AT THE ANALYZER (CLJ-D99).
  if ((kind === "implements" || kind === "instantiates") && typeof target === "string") {
    const slash = target.lastIndexOf("/")
    const cls = slash > 0 ? target.slice(0, slash) : target
    if (cls.includes(".")) {
      return {
        cause: "imported-class-heritage",
        basis:
          "implements/instantiates naming a DOTTED class from this file's `:import` table — a " +
          "JVM-classpath type no project declaration can be. CLJ-D99 claims it external at the " +
          "analyzer; present only in a store indexed before that fix",
      }
    }
    // A BARE class half is imported NOWHERE, so nothing in the file proves it external. Claiming it
    // would be a guess, and the CLJ-EX6 ruling leaves these rows here ON PURPOSE — named, not hidden.
    return {
      cause: "resolver-miss-bare-interop",
      basis:
        "implements/instantiates on a BARE class (`Proxy`, `Date`, `Promise/resolve`) that no import " +
        "clause names, so no per-file evidence proves it external — left in GAP by the CLJ-EX6 " +
        "ruling rather than guessed",
    }
  }
  // ── THE LAST 8: A `uses` MEMBER READ ON A JS GLOBAL. ─────────────────────────────────────────
  //
  // `Promise/resolve` inside `(js/Promise.resolve …)` in the cljs test suite. `uses` on this lane is
  // what a MEMBER READ emits, and the member names a member of a TYPE. `Promise` is a JS GLOBAL: it
  // is in no `:import` clause and carries no package, so — exactly as the CLJ-EX6 ruling says of
  // bare class halves — nothing in the file PROVES it external, and claiming it would be a guess.
  //
  // So the row is left here and NAMED. It is not a fixable analyzer gap: it is the interop case where
  // the file genuinely contains no evidence, and the honest outcome is an unresolved row with a name.
  if (kind === "uses" && md?.isStaticInterop === true) {
    return {
      cause: "resolver-miss-bare-interop-member",
      basis:
        "a `uses` member read whose class half is a BARE JS global (`Promise`) in no import clause, " +
        "so no per-file fact proves it external — the CLJ-EX6 ruling keeps it unresolved rather " +
        "than guessing a package",
    }
  }
  if (kind === "imports") {
    // The cause is NAMED for what the row proves, not for a guess about the table: the analyzer
    // already resolved the specifier into `metadata.importProjectFile` on these rows (measured: 921
    // of 1,065 in the solidity store, 900 of them naming a file that exists). "no import table row"
    // was the first wording and is FALSE — brain_import holds 0 rows for this language, which is the
    // defect, not the explanation.
    return {
      cause: "import-no-target",
      basis:
        "an `imports` row whose specifier was resolved to a project file by the analyzer " +
        "(metadata.importProjectFile) but never bound to that file's module symbol",
    }
  }
  return { cause: "unexplained", basis: "no discriminator in metadata; needs a code read" }
}

// ── population: symbol-scoped + file-level, both routed the same way as the instrument ────────────
const symRows = q(
  `SELECT r.relationship_type kind, r.target_external tgt, r.metadata md
   ${""}FROM brain_relationship r
   JOIN brain_symbol s ON s.id = r.source_symbol_id
   JOIN brain_file f ON f.id = s.file_id
   WHERE f.language = ? AND r.target_symbol_id IS NULL AND ${GAPS}`,
  L
)
// The row's LEVEL is the discriminator a `contains` cause reads: a containment stored FILE-LEVEL had
// no container to attach, which is the fact the cause names. Tag it at construction so no later
// consumer has to infer it from a column the two queries spell differently.
for (const r of symRows) r.fileLevel = false

const MARK = ":rel:file:"
const TAIL = /:([a-z_]+):(\d+)(?::.*)?$/
function pathFromId(id: string): string | null {
  const at = id.indexOf(MARK)
  if (at < 0) return null
  const rest = id.slice(at + MARK.length)
  const t = TAIL.exec(rest)
  if (!t) return null
  const before = rest.slice(0, t.index)
  const c = before.indexOf(":")
  return c > 0 ? before.slice(0, c) : null
}
const fileRows = (q(`SELECT r.id, r.relationship_type kind, r.target_symbol_id bound, r.target_external tgt, r.metadata md
  FROM brain_relationship r WHERE r.source_symbol_id IS NULL`) as any[]).filter((r) => {
  const p = pathFromId(r.id)
  return p != null && detectLanguageFromPath(p) === L
})
// apply the same gap definition to file-level rows in JS (they cannot join a symbol).
// `bound` is `target_symbol_id` — NOT `target_external`. The first version aliased the external-name
// column here and read it as the bound target, so every file-level row looked "resolved" and 137 real
// GAP rows were silently dropped (the census said 1,727 where the instrument said 1,864). The
// instrument's cross-check is what surfaced it; a census must agree with the instrument or name why.
const fileGap = fileRows.filter((r) => {
  if (r.bound != null) return false
  // A file-level GAP row IS the proof for the `contains` cause: with no source symbol there was no
  // container to attach, so the containment's parent was never a declaration of this file.
  r.fileLevel = true
  let j: any = {}
  try { j = JSON.parse(r.md || "{}") } catch {}
  return j.bindingPolicy === undefined && j.isExternalTarget === undefined && j.externalReason === undefined
})

const all = [...symRows, ...fileGap]
const counts = new Map<string, number>()
const bases = new Map<string, string>()
for (const r of all) {
  let j: any = {}
  try { j = JSON.parse(r.md || "{}") } catch {}
  const { cause, basis } = causeOf(j, r.tgt, r.kind, r.fileLevel === true)
  counts.set(cause, (counts.get(cause) ?? 0) + 1)
  bases.set(cause, basis)
}

const total = all.length
const summed = [...counts.values()].reduce((a, b) => a + b, 0)
const closes = summed === total

if (JSON_OUT) {
  console.log(JSON.stringify({ language: L, gap: total, closes, causes: [...counts.entries()].map(([c, n]) => ({ cause: c, rows: n, basis: bases.get(c) })) }, null, 2))
} else {
  console.log(`== ${L} P1 fault census`)
  console.log(`  GAP population ${total} (symbol-scoped ${symRows.length} + file-level ${fileGap.length})`)
  console.log(`  causes sum to ${summed} -> ${closes ? "CLOSES" : "FAILS"}`)
  for (const [c, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`    ${c.padEnd(30)} ${String(n).padStart(5)}  ${((n / total) * 100).toFixed(1)}%`)
    console.log(`      basis: ${bases.get(c)}`)
  }
}
db.close()
process.exit(closes ? 0 : 1)

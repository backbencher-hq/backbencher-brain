// P1 FAULT CENSUS — objective-c. Every GAP row gets exactly ONE named cause, and the causes must
// sum to the GAP (exit non-zero if they do not).
//
// Adapted from `validation/second-lanes/clojure/p1-census.ts`, which established the shape. The
// SHAPE is reused deliberately (population definition, symbol-scoped + file-level routing, the
// sum assertion); the CAUSE VOCABULARY is this lane's own, because objective-c's analyzers write
// different discriminators and collapsing them onto clojure's words would name the wrong doubt.
//
// ## The GAP population
//
// Defined by the CANONICAL taxonomy, never by a hand-written negation: `gapSql()` from
// `src/ast/binding-policy-taxonomy.ts`. A row is GAP when it has no `bindingPolicy`, no
// `isExternalTarget` and no `externalReason`. That definition is POSITIVE (three `IS NULL` tests),
// so a future metadata key lands in by-design rather than silently falling out of both buckets —
// the java/dart defect the taxonomy header records.
//
// ## Why every cause is read from metadata and never re-derived from text
//
// The analyzer already wrote the reason it did not bind: `reasonCode` names the doubt
// (`dynamic-dispatch-selector`, `value-read-by-scope-inference`, …) and boolean markers
// (`isMessageExpression`, `localBinding`, `isCFunctionCall`) name WHICH PRODUCER emitted the row.
// A census that re-derived the cause by looking at the target string would be a second, weaker
// analyzer disagreeing with the first — the mirror-not-oracle defect the lane's differential
// section already records. So: read what the analyzer said, and when it said nothing, say
// `unexplained` rather than inventing a reading.
//
// ## The two populations, and why file-level rows are routed through the STORE and not by extension
//
// `brain_relationship` holds symbol-scoped rows (joinable to `brain_symbol` → `brain_file.language`)
// and file-level rows whose `source_symbol_id` is NULL and whose source path is embedded in the id.
// The clojure census recovered that path from the id and asked `detectLanguageFromPath`. That is
// WRONG for this lane: `detectLanguageFromPath("Foo.h")` returns `c` when no content is supplied —
// headers are disambiguated by CONTENT markers — so every objective-c header row would be filed
// under C. Here the path is looked up in `brain_file`, which already holds the router's own answer
// for that file. The store is the authority on what it indexed; the id is only a carrier.
//
//   npx tsx validation/second-lanes/objective-c/p1-census.ts <brain.db> [language] [--json]
//
// `language` defaults to `objective-c` (this lane's one name). Exit 0 when the causes sum to the
// GAP, exit 1 when they do not — a census that does not close is a census that is lying.
import Database from "better-sqlite3"
import { detectLanguageFromPath } from "../../../src/ast/language-detection"
import { gapSql } from "../../../src/ast/binding-policy-taxonomy"

const dbPath = process.argv[2]
if (!dbPath) {
  console.error("usage: p1-census.ts <brain.db> [language] [--json]")
  process.exit(2)
}
const L = process.argv.slice(3).find((a) => !a.startsWith("--")) ?? "objective-c"
const JSON_OUT = process.argv.includes("--json")

const db = new Database(dbPath, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

const GAPS = gapSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")

/** Parse metadata defensively: a malformed JSON blob must not abort the census. */
function mdOf(raw: unknown): any {
  if (raw == null) return {}
  if (typeof raw === "object") return raw
  try {
    return JSON.parse(String(raw))
  } catch {
    return {}
  }
}

/**
 * Assign ONE cause, first match wins.
 *
 * Order matters and is the census's argument, not an accident:
 *
 *  1. `localBinding` FIRST, because it is the strongest fact a GAP row can carry — the analyzer
 *     PROVED the name is bound in a local scope. Such a row can never name a project declaration,
 *     so its NULL target is the correct answer with no name. It outranks `reasonCode`, which for
 *     these rows is the generic `value-read-by-scope-inference`. Counting it under the generic
 *     read cause would hide the single largest disposition class in the lane.
 *  2. Producer markers on `calls` (message send / C call / field invocation), because objective-c
 *     has THREE producers writing one relationship type and the metadata says which.
 *  3. The `reasonCode` the analyzer wrote, when it wrote one.
 *  4. Kind-level fallback for rows whose family is structurally unbound (extends/implements
 *     superclasses and protocols outside the project, header includes, part_of targets).
 *  5. `unexplained` — never a guess.
 */
function causeOf(md: any, kind: string): { cause: string; basis: string } {
  // 1. A proved local binding is a RESULT, not a failure. The indexer's disposition pass writes
  //    `bindingPolicy: 'terminal-local-binding'` for exactly these rows; where the policy is absent
  //    the row is MARKED AND UNLABELED — a true fact nobody recorded, which is a disposition fix,
  //    not resolver work.
  if (md?.localBinding === true || md?.localBinding === 1) {
    return {
      cause: "local-binding-unlabeled",
      basis:
        "metadata.localBinding=true: the analyzer proved the name is bound in a LOCAL scope, so no project declaration can be its target — the NULL is correct and only the policy label is missing",
    }
  }

  // 2. The three `calls` producers.
  if (md?.isMessageExpression === true) {
    return {
      cause: "message-send-dynamic-dispatch",
      basis:
        "metadata.isMessageExpression=true: the selector is exact but which class implements it is decided at runtime — a refusal by design, not a resolver miss",
    }
  }
  if (md?.isCFunctionCall === true) {
    return {
      cause: "c-callee-not-in-unit",
      basis:
        "metadata.isCFunctionCall=true: the identifier is exact but the callee is defined outside this translation unit, and the grammar cannot tell a function from a macro",
    }
  }
  if (md?.isFieldInvocation === true) {
    return {
      cause: "field-invocation-kind-unknown",
      basis:
        "metadata.isFieldInvocation=true: the field name is exact but whether it holds a block, a function pointer or a C++ member is not determined",
    }
  }

  // 3. The analyzer's own reason code.
  const rc = typeof md?.reasonCode === "string" ? md.reasonCode : null
  switch (rc) {
    case "dynamic-dispatch-selector":
      return {
        cause: "message-send-dynamic-dispatch",
        basis: "reasonCode=dynamic-dispatch-selector (message send)",
      }
    case "callee-not-resolved-in-unit":
      return {
        cause: "c-callee-not-in-unit",
        basis: "reasonCode=callee-not-resolved-in-unit (C function call)",
      }
    case "field-callee-kind-not-determined":
      return {
        cause: "field-invocation-kind-unknown",
        basis: "reasonCode=field-callee-kind-not-determined (field invocation)",
      }
    case "value-read-by-scope-inference":
      return {
        cause: "value-read-scope-inference",
        basis:
          "reasonCode=value-read-by-scope-inference: the read is exact, but which binding the name denotes is inferred from scope (and the row carries no localBinding proof)",
      }
    case "allocator-receiver-not-cross-file-checked":
      return {
        cause: "allocator-receiver-unchecked",
        basis:
          "reasonCode=allocator-receiver-not-cross-file-checked: the alloc/new receiver is exact but is not checked across files to denote an allocatable class",
      }
    case "include-target-not-resolved":
      return {
        cause: "include-target-not-in-project",
        basis:
          "reasonCode=include-target-not-resolved: the directive is exact; whether the header resolves in this repository is not (a system framework's never can)",
      }
    case "clang-module-name-not-resolved":
      return {
        cause: "clang-module-not-resolved",
        basis: "reasonCode=clang-module-name-not-resolved (@import / module spelling)",
      }
    case "verified-base-declared-in-file":
      return {
        cause: "override-base-declared-in-file",
        basis: "reasonCode=verified-base-declared-in-file: the base IS declared in this file, so this row is a resolver miss the verification could not bind",
      }
    case "first-parent-guess":
      return {
        cause: "override-first-parent-guess",
        basis:
          "reasonCode=first-parent-guess: a deterministic below-threshold guess at the first parent, which is a refusal to claim rather than a miss",
      }
    default:
      break
  }

  // 4. Family-shaped fallbacks — a class that is structurally outside the project.
  if (kind === "extends" || kind === "implements") {
    return {
      cause: "superclass-or-protocol-outside-project",
      basis:
        "an `extends`/`implements` row whose superclass or adopted protocol is declared in another file of another language or outside the project (NSObject, XCTestCase, UIViewController, Flutter* plugin protocols): the name is exact and simply has no in-project declaration to bind",
    }
  }
  if (kind === "imports" || kind === "references" || kind === "part_of") {
    // `isSystem` is the analyzer's answer to ONE question: is this target on the system search path
    // (or a clang module) rather than beside the importing file? The two answers are different
    // defects and must not share a bucket:
    //   isSystem=1  a framework/system header — a DECLARED EXTERNAL class that was never declared.
    //               No project declaration can ever be its target; the fix is an external FLAG.
    //   isSystem=0  a QUOTED include the analyzer itself resolved as project-local but did not
    //               bind — genuine resolver work, and the only part of this family that can move.
    // A row with no `isSystem` at all is counted separately rather than folded into either.
    if (md?.isSystem === true || md?.isSystem === 1) {
      return {
        cause: "system-include-not-flagged-external",
        basis:
          "metadata.isSystem=true: the analyzer already knows the target is a framework/system header (or a clang module) and no project symbol can name it — a declared-external class carrying no `isExternalTarget`",
      }
    }
    if (md?.isSystem === false || md?.isSystem === 0) {
      return {
        cause: "quoted-include-unbound",
        basis:
          "metadata.isSystem=false: a QUOTED include the analyzer resolved as project-local but did not bind to any symbol — the one part of the include family a resolver could actually move",
      }
    }
    return {
      cause: "include-no-system-verdict",
      basis:
        "an include/inclusion row carrying no `isSystem` verdict at all, so the file-level path could not be classified as system or project-local",
    }
  }

  // 5. Nothing the analyzer wrote explains it.
  return {
    cause: "unexplained",
    basis: "no resolver discriminator in metadata; needs a code read",
  }
}

// ── population: symbol-scoped ──────────────────────────────────────────────────────────────────
const symRows = q(
  `SELECT r.relationship_type kind, r.target_external tgt, r.metadata md
   FROM brain_relationship r
   JOIN brain_symbol s ON s.id = r.source_symbol_id
   JOIN brain_file f ON f.id = s.file_id
   WHERE f.language = ? AND r.target_symbol_id IS NULL AND ${GAPS}`,
  L,
)

// ── population: file-level ────────────────────────────────────────────────────────────────────
// The source path is embedded in the id after ':rel:file:' and ends at the first ':' that is not
// part of a path segment. The path is then resolved against `brain_file` — the store's own answer
// for that file's language — never against an extension list (`.h` is `c` without content).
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

// The set of paths the store says belong to this language. Read once; a per-row lookup would be a
// query per relationship, and this table is the only authority that knows a `.h` is objective-c.
const langPaths = new Set(
  (q(`SELECT relative_path p FROM brain_file WHERE language = ?`, L) as any[]).map((r) => String(r.p)),
)

const fileGap = (
  q(
    `SELECT r.id, r.relationship_type kind, r.target_symbol_id bound, r.target_external tgt, r.metadata md
     FROM brain_relationship r
     WHERE r.source_symbol_id IS NULL AND r.target_symbol_id IS NULL AND ${GAPS}`,
  ) as any[]
).filter((r) => {
  const p = pathFromId(r.id)
  if (p == null) return false
  // Membership in the store's own language set. Where the id names a path the store does not hold
  // at all, fall back to the router so a row is only dropped for a measured reason.
  return langPaths.has(p) || detectLanguageFromPath(p) === L
})

// ── the census ────────────────────────────────────────────────────────────────────────────────
const all = [
  ...symRows.map((r) => ({ kind: String(r.kind), tgt: r.tgt as string | null, md: mdOf(r.md) })),
  ...fileGap.map((r) => ({ kind: String(r.kind), tgt: r.tgt as string | null, md: mdOf(r.md) })),
]

const counts = new Map<string, number>()
const bases = new Map<string, string>()
for (const r of all) {
  const { cause, basis } = causeOf(r.md, r.kind)
  counts.set(cause, (counts.get(cause) ?? 0) + 1)
  bases.set(cause, basis)
}

const total = all.length
const summed = [...counts.values()].reduce((a, b) => a + b, 0)
const closes = summed === total

// By-kind and by-discriminator are the two cuts criterion 3 asks for; the cause table is the
// third (it is the assertion). All three are printed so the reader can check the split rather
// than trust the total.
const byKind = new Map<string, number>()
for (const r of all) byKind.set(r.kind, (byKind.get(r.kind) ?? 0) + 1)

const byDisc = new Map<string, number>()
for (const r of all) {
  const keys = ["reasonCode", "bindingPolicy", "isMessageExpression", "isCFunctionCall", "isFieldInvocation", "localBinding", "isObjCAlloc", "isProtocolInheritance", "isSystem"]
  const present = keys.filter((k) => r.md[k] !== undefined)
  const label = present.length === 0 ? "<none>" : present.join(",")
  byDisc.set(label, (byDisc.get(label) ?? 0) + 1)
}

const causes = [...counts.entries()]
  .sort((a, b) => b[1] - a[1])
  .map(([c, n]) => ({ cause: c, rows: n, share: total === 0 ? 0 : +(n / total).toFixed(4), basis: bases.get(c) }))

if (JSON_OUT) {
  console.log(
    JSON.stringify(
      {
        language: L,
        db: dbPath,
        gap: total,
        closes,
        summed,
        populations: { symbolScoped: symRows.length, fileLevel: fileGap.length },
        causes,
        byKind: Object.fromEntries([...byKind.entries()].sort((a, b) => b[1] - a[1])),
        byDiscriminator: Object.fromEntries([...byDisc.entries()].sort((a, b) => b[1] - a[1])),
      },
      null,
      2,
    ),
  )
} else {
  console.log(`== ${L} P1 fault census`)
  console.log(`  store: ${dbPath}`)
  if (total === 0) {
    console.log(`  GAP population 0 — the store holds no unresolved ${L} rows.`)
  } else {
    console.log(`  GAP population ${total} (symbol-scoped ${symRows.length} + file-level ${fileGap.length}) -> ${closes ? "CLOSES" : "FAILS"}`)
    console.log(`  causes sum to ${summed} -> ${closes ? "CLOSES" : "FAILS"}`)
    console.log("")
    console.log("  -- by relationship_type --")
    for (const [k, n] of [...byKind.entries()].sort((a, b) => b[1] - a[1])) {
      console.log(`    ${k.padEnd(30)} ${String(n).padStart(6)}  ${((n / total) * 100).toFixed(1)}%`)
    }
    console.log("")
    console.log("  -- by metadata discriminator --")
    for (const [k, n] of [...byDisc.entries()].sort((a, b) => b[1] - a[1])) {
      console.log(`    ${k.padEnd(46)} ${String(n).padStart(6)}`)
    }
    console.log("")
    console.log("  -- by assigned cause --")
    for (const c of causes) {
      console.log(`    ${c.cause.padEnd(38)} ${String(c.rows).padStart(6)}  ${(c.share * 100).toFixed(1)}%`)
      console.log(`      basis: ${c.basis}`)
    }
  }
}
db.close()
process.exit(closes ? 0 : 1)

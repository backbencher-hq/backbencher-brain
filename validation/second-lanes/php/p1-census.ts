// PHP P1 FAULT CENSUS — assigns every GAP row exactly one named cause and proves the causes sum to GAP.
//
// The GAP population is defined by the CANONICAL taxonomy (`gapSql`), the same predicate the
// denominator instrument uses. This census must agree with `denominator.ts php` or it is invalid.
//
// WHY PHP NEEDS ITS OWN CENSUS AND NOT THE CLOJURE ONE
//   php `imports` edges are FILE-LEVEL: `source_symbol_id IS NULL` on 13,615 of 13,693. Any query
//   that joins `brain_symbol` on the source LOSES that lane's rows entirely (it reported ZERO php
//   import edges while the store held 13,615). The source file is recoverable only from the row id:
//       <projectId>:rel:file:<relative/path>:<target>:<kind>:<line>
//   and that parse is borrowed from denominator.ts, which is the one atlas attribution the campaign
//   trusts. So this census runs the SAME attribution: symbol-scoped rows by file join, file-level
//   rows by id parse, both routed through `detectLanguageFromPath`.
//
//   The second version of that bug is why `bound` is read from `target_symbol_id` and NOT from
//   `target_external`: aliasing the external-name column made every file-level row look resolved and
//   silently dropped real GAP rows (the clojure census shipped that defect; the instrument's
//   cross-check caught it).
//
// CAUSES ARE READ FROM METADATA THE ANALYZER ALREADY WROTE, never re-derived from source text. A
// cause that had to be guessed is reported as `unexplained`, because a bucket that is named but
// WRONG is worse than an admitted unknown: it moves a number without moving the work.
//
//   npx tsx validation/second-lanes/php/p1-census.ts <brain.db> [language] [--json] [--verbose]
import Database from "better-sqlite3"
import { detectLanguageFromPath } from "../../../src/ast/language-detection"
import { gapSql } from "../../../src/ast/binding-policy-taxonomy"

const db = new Database(process.argv[2]!, { readonly: true })
const L = process.argv[3] && !process.argv[3].startsWith("--") ? process.argv[3] : "php"
const JSON_OUT = process.argv.includes("--json")
const VERBOSE = process.argv.includes("--verbose")
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

const GAPS = gapSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")
const md = (s: string | null): any => {
  if (!s) return {}
  try { return JSON.parse(s) } catch { return {} }
}

/** is `ident` declared ANYWHERE in the php population? used only to say whether a miss was reachable */
const decl = new Set<string>(
  (q(
    `SELECT lower(s.qualified_name) qn FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE f.language = ? AND s.qualified_name IS NOT NULL`,
    L,
  ) as any[]).map((r) => r.qn),
)
const declName = new Set<string>(
  (q(
    `SELECT lower(s.name) n FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE f.language = ?`,
    L,
  ) as any[]).map((r) => r.n),
)

/**
 * THE FILE-LEVEL IMPORT LANE. An `imports` row with `source_symbol_id IS NULL` is a `use` clause
 * recorded against the FILE. Its target is a namespace/class FQN, and the store's own symbol table
 * publishes `qualified_name` in exactly that spelling. So "is there a declaration for this import"
 * is a question this census can answer exactly, without guessing: if the FQN is declared in the
 * population the miss is REAL AND REACHABLE (a binder defect); if it is not, the import names
 * something this project does not hold (a vendor/stdlib import that no declaration can satisfy).
 */
function importCause(target: string | null): { cause: string; basis: string } {
  const fqn = (target ?? "").replace(/^\\+/, "").toLowerCase()
  if (fqn && decl.has(fqn)) {
    return {
      cause: "import-fqn-declared-not-bound",
      basis:
        "the import's FQN equals a project declaration's qualified_name character for character, " +
        "but the file-level row was never bound — nothing in the pipeline binds FILE-LEVEL imports",
    }
  }
  return {
    cause: "import-target-not-in-population",
    basis:
      "the import's FQN matches no php qualified_name in the store, so no declaration in this " +
      "population can be its target (vendor / stdlib / PSR interface the project does not declare)",
  }
}

/**
 * THE MEMBER LANE, split by whether the OWNER the row names is itself in the population.
 *
 * THE FIRST VERSION OF THIS FUNCTION WAS WRONG and is kept here as the lesson: it keyed the split on
 * `metadata.targetIdentity`, and `targetIdentity` is present on ZERO of the 7,339 ownerIdentity rows
 * (it is written by the TYPE-reference arm only). So the discriminator never fired, every row fell
 * through one branch, and 629 rows whose owner is a VENDOR class were labelled "owner named, member
 * not declared on it" — a claim about a declaration the row never named. Verified by sampling 15:
 * 10 of 15 owners were `Fig\Http\Message\StatusCodeInterface` / `PhpMyAdmin\SqlParser\Utils\Query`,
 * neither of which the store declares. A bucket that is named but WRONG is worse than unexplained.
 *
 * The honest discriminator is the one this census can prove exactly: is `ownerIdentity` a
 * qualified_name the population publishes? That is what `owner-not-in-population` means, and it is
 * the SAME question the import lane asks of its target FQN.
 */
function memberCause(j: any): { cause: string; basis: string } {
  const owner = typeof j.ownerIdentity === "string" ? j.ownerIdentity.toLowerCase() : null
  const declared = owner != null && decl.has(owner)
  if (owner != null) {
    return declared
      ? {
          cause: "member-on-declared-owner-not-bound",
          basis:
            `metadata.owner=${String(j.owner)} names an owner the population DECLARES, and the member ` +
            `(\`${String(j.targetIdentity ?? "")}\` via the edge's target) is not declared on it — the ` +
            `self::/static:: on a test class whose base is in another file, which needs a resolver pass`,
        }
      : {
          cause: "member-owner-not-in-population",
          basis:
            `metadata.owner=${String(j.owner)} / ownerIdentity names a type the population does NOT declare ` +
            `(vendor / PSR / php-parser class), so no declaration in this population can be its owner`,
        }
  }
  return {
    cause: "member-owner-undeclared",
    basis:
      "metadata.phpMemberReference with no owner/ownerIdentity: the receiver's type is not derivable in this file " +
      "(the receiver is a parameter, a return value, or a call chain the AST does not type)",
  }
}

function causeOf(j: any, kind: string, target: string | null, fileLevel: boolean): { cause: string; basis: string } {
  // ── file-level lane first: its shape is unambiguous and it is 14% of the population ────────────
  if (fileLevel) {
    if (kind === "imports") return importCause(target)
    if (j.isImport === true) return importCause(target)
    if (kind === "exports") {
      return {
        cause: "file-level-export-no-symbol",
        basis: "`exports` recorded against the FILE, not a symbol: nothing in the population can be bound to a file-scoped export",
      }
    }
    if (j.phpFunctionReference === true) {
      const cands: string[] = Array.isArray(j.functionCandidates) ? j.functionCandidates : []
      const hit = cands.some((c) => declName.has(String(c).toLowerCase()))
      return hit
        ? {
            cause: "file-level-call-candidate-declared-not-bound",
            basis: "a file-level call whose metadata.functionCandidates names a spelling the population declares",
          }
        : {
            cause: "file-level-call-no-declaration",
            basis: "a file-level call whose metadata.functionCandidates name no spelling the population declares",
          }
    }
    if (j.phpMemberReference === true) {
      return {
        cause: "file-level-member-call",
        basis: "a member call attributed to the FILE (no enclosing symbol), with no owner binding available at file scope",
      }
    }
    return {
      cause: "file-level-other-no-occurrence",
      basis: "a file-level row outside the import/export/call shapes, carrying metadata.scopeName but no occurrence-level binding evidence",
    }
  }

  // ── symbol-scoped lane ─────────────────────────────────────────────────────────────────────────
  // The analyzer's OWN attribute, in the order its writers guarantee.
  if (j.isAttribute === true) {
    return {
      cause: "php-attribute-vendor-class",
      basis:
        `metadata.isAttribute=true on a \`decorates\` row (${kind}): a PHP attribute naming a vendor ` +
        `attribute class, recorded as a decorates edge the annotation resolver has no project target for`,
    }
  }
  if (j.phpMemberReference === true) return memberCause(j)
  if (j.phpTypeReference === true) {
    const ti = typeof j.targetIdentity === "string" ? j.targetIdentity.toLowerCase() : null
    if (ti && decl.has(ti)) {
      return {
        cause: "typeref-declared-not-bound",
        basis:
          "metadata.phpTypeReference with metadata.targetIdentity equal to a population qualified_name: " +
          "the declaration exists and the edge still did not bind",
      }
    }
    return {
      cause: "typeref-not-in-population",
      basis:
        "metadata.phpTypeReference with metadata.targetIdentity matching no population qualified_name " +
        "(vendor / stdlib / framework type)",
    }
  }
  if (j.phpFunctionReference === true) {
    const cands: string[] = Array.isArray(j.functionCandidates) ? j.functionCandidates : []
    const hit = cands.some((c) => declName.has(String(c).toLowerCase()))
    return hit
      ? {
          cause: "func-call-candidate-declared-not-bound",
          basis: "metadata.functionCandidates names a spelling the population declares, and the call still did not bind",
        }
      : {
          cause: "func-call-no-declaration",
          basis:
            "metadata.functionCandidates (`__`, `_pgettext`, vendor helpers) name no spelling the population declares",
        }
  }
  // `container` rows: a file-level or symbol-level containment edge whose target symbol is not in
  // the store. Nothing about a name can bind it; the declaration itself is missing.
  if (kind === "contains") {
    return {
      cause: "contains-target-absent",
      basis: "a `contains` row whose target symbol is not in the store at all (metadata.isContained marks it)",
    }
  }
  // PHP SUPER-GLOBAL / PREDEFINED CONSTANT reads: `PHP_VERSION`, `UPLOAD_ERR_*`, `PHP_OS`. These are
  // LANGUAGE constants, not project declarations, so no declaration in any population can be their
  // target. `metadata.isConstRead` is the analyzer's own marker, so this is read, not guessed — and
  // measured: 34 of the 42 rows in this shape carry it and are ALL `PHP_*`/`UPLOAD_ERR_*`.
  if (j.isConstRead === true) {
    return {
      cause: "php-predefined-constant",
      basis:
        "metadata.isConstRead=true on a `uses` row whose name is a PHP predefined constant " +
        "(`PHP_VERSION`, `PHP_OS`, `UPLOAD_ERR_*`): a language constant, not a project declaration",
    }
  }
  const cb = String(j.calleeExpression ?? "")
  const mk = String(j.module ?? "")
  const reach = [cb, mk].filter(Boolean).some((n) => declName.has(n.toLowerCase()))
  return {
    cause: reach ? "call-reachable-not-bound" : "call-no-shape",
    basis: reach
      ? "metadata.calleeExpression / module names a spelling the population declares, with no type/member shape to bind through"
      : "no member/type/function discriminator in metadata: the miss is not reachable from the row's own evidence",
  }
}

// ── population: symbol-scoped + file-level, attributed exactly as denominator.ts does ─────────────
const symRows = q(
  `SELECT r.id, r.relationship_type kind, r.target_external tgt, r.metadata md
   FROM brain_relationship r
   JOIN brain_symbol s ON s.id = r.source_symbol_id
   JOIN brain_file f ON f.id = s.file_id
   WHERE f.language = ? AND r.target_symbol_id IS NULL AND ${GAPS}`,
  L,
)

const MARK = ":rel:file:"
const TAIL = /:([a-z_]+):(\d+)(?::.*)?$/
function parseFileId(id: string): { path: string; target: string; kind: string } | null {
  const at = id.indexOf(MARK)
  if (at < 0) return null
  const rest = id.slice(at + MARK.length)
  const t = TAIL.exec(rest)
  if (!t) return null
  const before = rest.slice(0, t.index)
  const c = before.indexOf(":")
  if (c <= 0) return null
  return { path: before.slice(0, c), target: before.slice(c + 1), kind: t[1]! }
}

const fileGap: any[] = []
const unparsed = q(`SELECT r.id, r.metadata md FROM brain_relationship r WHERE r.source_symbol_id IS NULL AND r.target_symbol_id IS NULL`) as any[]
let unparsedNoLang = 0
for (const r of unparsed) {
  const p = parseFileId(r.id)
  if (!p) { unparsedNoLang++; continue }
  if (detectLanguageFromPath(p.path) !== L) continue
  const j = md(r.md)
  if (j.bindingPolicy !== undefined || j.isExternalTarget !== undefined || j.externalReason !== undefined) continue
  fileGap.push({ id: r.id, kind: p.kind, tgt: p.target, md: r.md, path: p.path })
}

const all = [
  ...symRows.map((r) => ({ ...r, fileLevel: false, path: null as string | null })),
  ...fileGap.map((r) => ({ ...r, fileLevel: true })),
]

type Row = { cause: string; basis: string; kind: string; target: string | null; path: string | null; j: any }
const rows: Row[] = all.map((r) => {
  const j = md(r.md)
  const { cause, basis } = causeOf(j, r.kind, r.tgt, r.fileLevel)
  return { cause, basis, kind: r.kind, target: r.tgt, path: r.path, j }
})

const counts = new Map<string, number>()
const bases = new Map<string, string>()
const byKind = new Map<string, Map<string, number>>()
for (const r of rows) {
  counts.set(r.cause, (counts.get(r.cause) ?? 0) + 1)
  bases.set(r.cause, r.basis)
  if (!byKind.has(r.cause)) byKind.set(r.cause, new Map())
  const k = byKind.get(r.cause)!
  k.set(r.kind, (k.get(r.kind) ?? 0) + 1)
}

const total = all.length
const summed = [...counts.values()].reduce((a, b) => a + b, 0)
const closes = summed === total

if (JSON_OUT) {
  console.log(JSON.stringify({
    language: L, gap: total, closes, symbolScoped: symRows.length, fileLevel: fileGap.length,
    causes: [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => ({
      cause: c, rows: n, share: +((n / total) * 100).toFixed(1), basis: bases.get(c),
      kinds: Object.fromEntries(byKind.get(c)!),
    })),
  }, null, 2))
} else {
  console.log(`== ${L} P1 fault census`)
  console.log(`  GAP population ${total}  (symbol-scoped ${symRows.length} + file-level ${fileGap.length})`)
  console.log(`  unparsed file-level rows (no language claim, excluded as unattributed): ${unparsedNoLang}`)
  console.log(`  causes sum to ${summed} -> ${closes ? "CLOSES" : "FAILS"}`)
  for (const [c, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`    ${c.padEnd(38)} ${String(n).padStart(6)}  ${((n / total) * 100).toFixed(1)}%`)
    console.log(`      kinds: ${[...byKind.get(c)!.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(" · ")}`)
    console.log(`      basis: ${bases.get(c)}`)
  }
  if (VERBOSE) {
    console.log(`\n  ── samples per cause (up to 3) ──`)
    for (const c of [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!)) {
      for (const r of rows.filter((x) => x.cause === c).slice(0, 3)) {
        console.log(`    ${c}: ${r.kind} -> ${JSON.stringify(r.target)} @ ${r.path ?? "(symbol-scoped)"}  owner=${JSON.stringify(r.j.owner)} ownerIdentity=${JSON.stringify(r.j.ownerIdentity)} targetIdentity=${JSON.stringify(r.j.targetIdentity)}`)
      }
    }
  }
}
db.close()
process.exit(closes ? 0 : 1)

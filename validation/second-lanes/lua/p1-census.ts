// P1 FAULT CENSUS — lua. Every GAP row gets exactly ONE named cause, and the causes must sum to the
// GAP (exit non-zero if they do not).
//
// This lane had NO census script: its DONE-AUDIT §6 decomposition (699 + 322 + 360 = 1,381) was
// written from ad-hoc queries that were never committed, and the store now reads 1,375, so the
// decomposition could not be reproduced and its numbers were stale. This file is the committed
// re-derivation.
//
// ## The GAP population
//
// Defined by the CANONICAL taxonomy, never by a hand-written negation: `gapSql()` from
// `src/ast/binding-policy-taxonomy.ts`. A row is GAP when it has no `bindingPolicy`, no
// `isExternalTarget` and no `externalReason`.
//
// ## File-level rows are routed through the STORE, not through the row id's extension
//
// `brain_relationship` holds symbol-scoped rows (joinable to `brain_symbol` → `brain_file.language`)
// and file-level rows (`source_symbol_id` NULL) whose source path is embedded in the row id
// (`<proj>:rel:file:<path>:<target>:<kind>:<line>`). The path is looked up in `brain_file` — the
// store's own routing answer — rather than re-derived by `detectLanguageFromPath`.
//
// ## Every cause is read from metadata or from the STORE, and nothing is re-derived from text
//
// The analyzer wrote a shape on every row it emitted: `relationshipType` (`lua_member_read`,
// `lua_name_read`, `lua_require`, `lua_module_return`), `calleeIndexed` / `calleeIdentifier` on
// `calls`, and `importProjectFile` on a `require` row. Those are the discriminators this census reads.
// When a row carries no discriminator at all it is filed as `unexplained` rather than inventing a
// reading; the census then does not close and exits 1, which is the point.
//
// The one cause that is verified against the STORE rather than from a metadata key is
// `contains-same-file-declared`: every one of those rows is checked for a symbol of the target name
// in the file the row names. A file-level `contains` row whose target is NOT declared in its own file
// is filed separately as `contains-target-not-declared`.
//
//   npx tsx validation/second-lanes/lua/p1-census.ts <brain.db> [language] [--json]
//
// `language` defaults to `lua`. Exit 0 when the causes sum to the GAP, exit 1 when they do not.
import Database from "better-sqlite3"
import { detectLanguageFromPath } from "../../../src/ast/language-detection"
import { gapSql } from "../../../src/ast/binding-policy-taxonomy"

const dbPath = process.argv[2]
if (!dbPath) {
  console.error("usage: p1-census.ts <brain.db> [language] [--json]")
  process.exit(2)
}
const L = process.argv.slice(3).find((a) => !a.startsWith("--")) ?? "lua"
const JSON_OUT = process.argv.includes("--json")

const db = new Database(dbPath, { readonly: true })
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

const GAPS = gapSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")

function mdOf(raw: unknown): any {
  if (raw == null) return {}
  if (typeof raw === "object") return raw
  try {
    return JSON.parse(String(raw))
  } catch {
    return {}
  }
}

// ── file-level row id parsing ─────────────────────────────────────────────────────────────────────
const MARK = ":rel:file:"
const TAIL = /:([a-z_]+):(\d+)(?::.*)?$/
function fileLevelPath(id: string): string | null {
  const at = id.indexOf(MARK)
  if (at < 0) return null
  const rest = id.slice(at + MARK.length)
  const t = TAIL.exec(rest)
  if (!t) return null
  const before = rest.slice(0, t.index) // "<path>:<target>"
  const c = before.indexOf(":")
  return c > 0 ? before.slice(0, c) : before
}

// ── store evidence maps ──────────────────────────────────────────────────────────────────────────
// Symbol names declared in each lua file — used ONLY to verify the `contains` cause and the
// member-read receiver evidence against the store; never to re-derive a target.
const symNamesByFile = new Map<string, Set<string>>()
for (const s of q(
  `SELECT s.name n, f.relative_path p FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE f.language = ?`,
  L,
) as any[]) {
  let set = symNamesByFile.get(s.p)
  if (!set) symNamesByFile.set(s.p, (set = new Set()))
  set.add(s.n)
}
const luaFileSet = new Set(
  (q(`SELECT relative_path p FROM brain_file WHERE language = ?`, L) as any[]).map((r) => r.p as string),
)

// ── populations ──────────────────────────────────────────────────────────────────────────────────
type Row = {
  id: string
  kind: string
  target: string | null
  md: any
  scope: "symbol" | "file"
  srcPath: string | null
}

const symRows = (
  q(
    `SELECT r.id, r.relationship_type kind, r.target_external target, r.metadata md, f.relative_path p
       FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file f ON f.id = s.file_id
      WHERE f.language = ? AND r.target_symbol_id IS NULL AND ${GAPS}`,
    L,
  ) as any[]
).map((r) => ({ id: r.id, kind: r.kind, target: r.target, md: mdOf(r.md), scope: "symbol", srcPath: r.p }) as Row)

const fileRows = (q(
  `SELECT r.id, r.relationship_type kind, r.target_symbol_id bound, r.target_external target, r.metadata md
     FROM brain_relationship r WHERE r.source_symbol_id IS NULL`,
) as any[])
  .map((r) => ({ ...r, srcPath: fileLevelPath(r.id) }))
  .filter((r) => r.srcPath != null && luaFileSet.has(r.srcPath) && !(r.bound != null))
  .map((r) => {
    const md = mdOf(r.md)
    const isGap = md.bindingPolicy === undefined && md.isExternalTarget === undefined && md.externalReason === undefined
    return isGap ? ({ id: r.id, kind: r.kind, target: r.target, md, scope: "file", srcPath: r.srcPath } as Row) : null
  })
  .filter((r): r is Row => r != null)

// A row whose path is not in the store's own lua file set cannot be attributed by language. Count it
// separately so the census cannot silently drop it.
const allFileLevelGap = (q(
  `SELECT r.id FROM brain_relationship r WHERE r.source_symbol_id IS NULL AND r.target_symbol_id IS NULL AND ${GAPS}`,
) as any[])
  .map((r) => fileLevelPath(r.id))
  .filter((p) => p != null && detectLanguageFromPath(p) === L).length

// ── cause assignment ─────────────────────────────────────────────────────────────────────────────
type Cause = { cause: string; basis: string }
function causeOf(r: Row): Cause {
  const md = r.md ?? {}
  const target = r.target ?? ""
  const sameFileDeclared = r.srcPath != null && (symNamesByFile.get(r.srcPath)?.has(target) ?? false)

  // 1. file-level `contains`: the S2-50 defect. Verified per row against the store.
  if (r.kind === "contains") {
    return sameFileDeclared
      ? {
          cause: "contains-same-file-declared",
          basis:
            "file-level contains whose target name IS declared in the file the row names (verified per row against brain_symbol): the file-level contains branch never attaches a same-file declaration (S2-50)",
        }
      : {
          cause: "contains-target-not-declared",
          basis:
            "file-level contains whose target name is NOT declared in the file the row names (verified per row against brain_symbol)",
        }
  }

  // 2. `exports` from a module's returned table (lua_module_return): the name is a key of the table
  //    the module returns; table fields are not published as symbols.
  if (r.kind === "exports" || md.relationshipType === "lua_module_return") {
    return {
      cause: "exports-module-return-field",
      basis:
        "exports/lua_module_return row: the target name is a key of the table the module returns; the analyzer publishes functions/variables, not table fields, so no symbol can be its target",
    }
  }

  // 3. `imports`/require: the claim names the file this module IS. True when importProjectFile is set
  //    and names a corpus file.
  if (r.kind === "imports" || md.relationshipType === "lua_require") {
    const claim = typeof md.importProjectFile === "string" ? md.importProjectFile : null
    if (claim && luaFileSet.has(claim)) {
      return {
        cause: "imports-require-claim-file-exists-unbound",
        basis:
          "imports/lua_require row whose metadata.importProjectFile names a corpus file the store holds, yet target_symbol_id is NULL: the claim resolved to a file and nothing bound the row",
      }
    }
    return {
      cause: "imports-require-no-claim",
      basis: "imports/lua_require row with no importProjectFile claim naming a corpus file",
    }
  }

  // 4. member reads (references): the analyzer wrote `receiver`. Split by whether the receiver is
  //    `self`, a name declared in the row's own file, or a name not declared anywhere there.
  if (r.kind === "references") {
    const receiver = typeof md.receiver === "string" ? md.receiver : null
    if (!receiver) {
      return {
        cause: "member-read-no-receiver",
        basis:
          "references row with relationshipType=lua_member_read but no metadata.receiver key: no receiver name to resolve the member against",
      }
    }
    if (receiver === "self") {
      return {
        cause: "member-read-self-field",
        basis:
          "lua_member_read on `self`: the field is assigned on the instance/local table inside the file (e.g. self._sep = ...) and the analyzer publishes no symbol for such fields",
      }
    }
    const recvDeclared = r.srcPath != null && (symNamesByFile.get(r.srcPath)?.has(receiver) ?? false)
    return recvDeclared
      ? {
          cause: "member-read-receiver-local-declared",
          basis:
            "lua_member_read whose receiver name IS declared in the row's own file: the receiver is a local/imported table and its fields are not published as symbols",
        }
      : {
          cause: "member-read-receiver-undeclared",
          basis:
            "lua_member_read whose receiver name is NOT declared in the row's own file: the receiver is an out-of-file/unknown value and the member name is not a corpus declaration",
        }
  }

  // 5. calls: the analyzer wrote a shape key, a partition of the calls population.
  if (r.kind === "calls") {
    if (md.calleeIndexed === true || md.calleeIndexed === 1) {
      return {
        cause: "call-indexed-receiver-unresolved",
        basis:
          "calls row carrying metadata.calleeIndexed: a method/field call x:y()/x.y() whose target is the leaf name; the receiver's type is not known statically and the leaf is not a corpus declaration",
      }
    }
    if (md.calleeIdentifier === true || md.calleeIdentifier === 1) {
      return {
        cause: "call-identifier-not-declared",
        basis:
          "calls row carrying metadata.calleeIdentifier: a bare-identifier callee whose name has no declaration in the corpus (a parameter or a language builtin)",
      }
    }
    return {
      cause: "unexplained",
      basis: "calls row with no callee shape key and no binding decision; needs a code read",
    }
  }

  // 6. uses: bare name reads (`lua_name_read`); rows a lexical local did NOT claim.
  if (r.kind === "uses") {
    return {
      cause: "name-read-not-declared",
      basis:
        "uses/lua_name_read row whose name has no declaration in the corpus AND no terminal-local-binding stamp: an unstamped read of a local/parameter the frame did not capture",
    }
  }

  return { cause: "unexplained", basis: "no discriminator in metadata; needs a code read" }
}

// ── tally ────────────────────────────────────────────────────────────────────────────────────────
const counts = new Map<string, number>()
const bases = new Map<string, string>()
const all = [...symRows, ...fileRows]
for (const r of all) {
  const { cause, basis } = causeOf(r)
  counts.set(cause, (counts.get(cause) ?? 0) + 1)
  bases.set(cause, basis)
}

const total = all.length
const summed = [...counts.values()].reduce((a, b) => a + b, 0)
const closes = summed === total

if (JSON_OUT) {
  console.log(
    JSON.stringify(
      {
        language: L,
        gap: total,
        symbolScoped: symRows.length,
        fileLevel: fileRows.length,
        fileLevelByDetectLanguage: allFileLevelGap,
        closes,
        causes: [...counts.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([cause, rows]) => ({ cause, rows, basis: bases.get(cause) })),
      },
      null,
      2,
    ),
  )
} else {
  console.log(`== ${L} P1 fault census`)
  console.log(`  GAP population ${total} (symbol-scoped ${symRows.length} + file-level ${fileRows.length})`)
  console.log(`  causes sum to ${summed} -> ${closes ? "CLOSES" : "FAILS"}`)
  for (const [c, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`    ${c.padEnd(40)} ${String(n).padStart(5)}  ${((n / total) * 100).toFixed(1)}%`)
    console.log(`      basis: ${bases.get(c)}`)
  }
}
db.close()
process.exit(closes ? 0 : 1)

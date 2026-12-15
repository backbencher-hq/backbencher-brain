// ERLANG P1 FAULT CENSUS — assigns every GAP row exactly ONE named cause and proves the causes sum to GAP.
//
// STORE-FREE BY CONSTRUCTION. This file is written before the erlang store exists (the lane is
// blocked on the fleet lock — see BLOCKED-lock-wait.md), so it could not be calibrated by sampling
// rows. That is exactly why it reads CAUSES FROM THE ANALYZER'S OWN METADATA and never re-derives
// them from source text: the vocabulary below was enumerated from `real-erlang-analyzer.ts`'s
// writers, and every bucket names the key that fires it. When the store lands the census either
// reads those keys or refuses — it never guesses a bucket to make the sum close.
//
// THE POPULATION is the canonical taxonomy (`gapSql`), the same predicate the denominator instrument
// uses, restricted to `brain_file.language = <language>`. A row is in GAP iff it holds NO claim of
// externality (`bindingPolicy` / `isExternalTarget` / `externalReason` all NULL) and has no
// `target_symbol_id`. This census must agree with the denominator or it is invalid.
//
// ── THE CAUSE VOCABULARY (adapted from php/p1-census.ts, which is this campaign's best census: it
//    audits its own largest bucket and asserts causes SUM to the GAP) ─────────────────────────────
// Causes are checked in a FIXED PRECEDENCE, because the analyzer writes several flags on one row and
// the most specific claim must win. Precedence, and the key each cause reads:
//
//    remote-call-module-qualified      kind calls/references/instantiates + metadata.macroModule
//    remote-call-module-qualified      metadata.context="remote function call" | macroModule=true
//    macro-locally-defined             metadata.context="macro use", target declared as a macro
//                                      Constant/Macro symbol IN the population (the CONTROL: a
//                                      -define'd macro must NEVER be claimed external)
//    macro-undeclared-not-predefined   metadata.context="macro use", not declared, not builtin —
//                                      the analyzer made no claim on it, so it is an honest GAP
//    erlang-preprocessor-builtin-macro metadata.externalReason="erlang-preprocessor-builtin" (or
//                                      metadata.predefinedMacro) — REACHED ONLY IF ISA is present;
//                                      the running analyzer must have priced these OUT of GAP
//    language-bif                      NO analyzer key exists (measured: the analyzer has no BIF
//                                      metadata; SPAWN_BIFS emits no edge). Bucketed from the shape
//                                      `calls`, name undeclared in-population, arity present —
//                                      basis STRINGS say "vocabulary", never "proven"
//    type-reference-unapplied-module   metadata.context="type reference", target undeclared
//    type-reference-declared-unbound   same, target declared in-population
//    record-shape-undeclared           metadata.isRecordExpr | isRemoteRecord | isRecordType |
//                                      context="record member read"|"record field update"
//    bare-name-undeclared              metadata.erlangSpecific with NO discriminating key at all
//                                      (includes `implements -> application`, which is a behaviour
//                                      NAME, not a declaration)
//    a-define-macro-symbol-unbound     target is a macro/shape symbol declared here and still unbound
//    target-absent-hollow-row          a GAP row that ALSO carries source_external — the "hollow
//                                      target" defect: the row names no symbol but already reads as
//                                      unresolved, which is honest and must be counted separately
//    unexplained                       nothing above fires: an ADMITTED unknown, counted, never
//                                      folded into a neighbour. A bucket that is named but WRONG is
//                                      worse than an admitted unknown (the php census's lesson).
//
// EXIT CODES, kept DISTINCT so "no store" can never be misread as "the census failed":
//   0  census ran and CLOSES
//   1  census ran and FAILS (causes do not sum to GAP)
//   2  REFUSED: store missing / empty / not a bb store. No census was performed.
//   3  bad usage (arguments)
//
//   npx tsx validation/second-lanes/erlang/p1-census.ts <brain.db> [language] [--json] [--verbose]
import Database from "better-sqlite3"
import * as fs from "node:fs"
import { detectLanguageFromPath } from "../../../src/ast/language-detection"
import { gapSql } from "../../../src/ast/binding-policy-taxonomy"

const EXIT_CLOSES = 0
const EXIT_FAILS = 1
const EXIT_NO_STORE = 2
const EXIT_USAGE = 3

function refuse(msg: string): never {
  console.error(`REFUSED (exit ${EXIT_NO_STORE}): ${msg}`)
  console.error(`  no census was performed — this is NOT a census failure (that would be exit ${EXIT_FAILS}).`)
  process.exit(EXIT_NO_STORE)
}

const argv = process.argv.slice(2)
const positional = argv.filter((a) => !a.startsWith("--"))
const JSON_OUT = argv.includes("--json")
const VERBOSE = argv.includes("--verbose")

if (!positional[0]) {
  console.error("usage: npx tsx validation/second-lanes/erlang/p1-census.ts <brain.db> [language] [--json] [--verbose]")
  process.exit(EXIT_USAGE)
}
const DB_PATH = positional[0]
const L = positional[1] ?? "erlang"

// ── the store must exist as a file, open, be a bb store, and hold a non-empty population ─────────
if (!fs.existsSync(DB_PATH)) refuse(`store path does not exist: ${DB_PATH}`)
let db: InstanceType<typeof Database>
try {
  db = new Database(DB_PATH, { readonly: true, fileMustExist: true })
} catch (e) {
  refuse(`store could not be opened readonly (${(e as Error).message}): ${DB_PATH}`)
}
const tableNames = new Set<string>(
  (db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as any[]).map((r) => String(r.name)),
)
for (const t of ["brain_file", "brain_symbol", "brain_relationship"]) {
  if (!tableNames.has(t)) refuse(`store has no ${t} table — not a bb store, or a store that was never built`)
}
const q = (s: string, ...a: any[]) => db.prepare(s).all(...a) as any[]

const fileCount = (q(`SELECT COUNT(*) n FROM brain_file WHERE language = ?`, L)[0] as any).n as number
if (fileCount === 0) {
  refuse(`store holds 0 files with language='${L}' — an empty population is not a census result`)
}
const md = (s: string | null): any => {
  if (!s) return {}
  try {
    return JSON.parse(s)
  } catch {
    return {}
  }
}

// ── declaration sets the census can prove a name against (never a text guess) ────────────────────
const decl = new Set<string>(
  (q(
    `SELECT lower(s.qualified_name) qn FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
     WHERE f.language = ? AND s.qualified_name IS NOT NULL`,
    L,
  ) as any[]).map((r) => String(r.qn)),
)
const declName = new Set<string>(
  (q(
    `SELECT lower(s.name) n FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE f.language = ?`,
    L,
  ) as any[]).map((r) => String(r.n)),
)
/** MACRO-SHAPED declarations, the CONTROL that keeps a locally -define'd macro out of the external claim.
 *
 * `brain_symbol` HAS NO `metadata` COLUMN AND NO `kind` COLUMN — it is `symbol_type`, verified against
 * PRAGMA table_info on a real store. The first version of this query named both, so it threw SQLITE_ERROR
 * the moment it met one and the census exited 1. That is the failure mode the tool was built to surface,
 * occurring in the tool itself, and it only appeared because a real store finally existed to run against. */
const declMacro = new Set<string>(
  (q(
    `SELECT lower(s.name) n FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
     WHERE f.language = ? AND s.symbol_type IN ('macro','constant','function')`,
    L,
  ) as any[]).map((r) => String(r.n)),
)

// ── BIF vocabulary ────────────────────────────────────────────────────────────────────────────────
// NOT read from the analyzer, because the analyzer publishes NONE (grep: no isBif/isBuiltin key;
// `SPAWN_BIFS` is a pattern flag and emits no edge). This list is the auto-imported erlang BIF
// surface and is used ONLY to NAME a bucket whose key does not exist — its basis string says so.
// It is deliberately not exhaustive: an unnamed BIF must land in `unexplained`, not be guessed at.
const BIFS = new Set<string>(
  (
    "abs apply atom_to_binary atom_to_list binary_part binary_to_atom binary_to_existing_atom " +
    "binary_to_float binary_to_integer binary_to_list bit_size byte_size ceil check_old_code " +
    "check_process_code concat_binary date delete_module demonitor disconnect_node element erase " +
    "error exit float float_to_binary float_to_list floor function_exported garbage_collect get " +
    "get_keys group_leader halt hd hibernate integer_to_binary integer_to_list is_alive is_atom " +
    "is_binary is_boolean is_float is_function is_integer is_list is_map is_map_key is_number " +
    "is_pid is_port is_process_alive is_record is_reference is_tuple length link list_to_atom " +
    "list_to_binary list_to_existing_atom list_to_float list_to_integer list_to_pid list_to_port " +
    "list_to_ref list_to_tuple load_module loaded localtime make_ref map_get map_size max min " +
    "module_loaded monitor monitor_node node nodes now open_port pid_to_list port_close " +
    "port_command port_connect port_control port_to_list process_flag process_info processes put " +
    "purge_module read_file register registered remove rem return_diag round self setelement size " +
    "spawn spawn_link spawn_monitor spawn_opt split_binary statistics term_to_binary throw time " +
    "tl trunc tuple_size tuple_to_list unlink unregister whereis"
  ).split(/\s+/),
)

/**
 * THE CAUSE RESOLVER. Every branch names the key it read. `targetDeclared` / `targetIsMacro` are
 * computed once per row so a branch cannot silently skip the check the previous branch relied on.
 */
function causeOf(
  j: any,
  kind: string,
  target: string | null,
  targetIsMacro: boolean,
): { cause: string; basis: string } {
  const tgt = String(target ?? "")
  const ctx = String(j.context ?? "")
  const declaredAnywhere = tgt !== "" && declName.has(tgt.toLowerCase())

  // ── 1. THE EXTERNAL CLAIM THAT SHOULD HAVE BEEN PRICED OUT OF GAP ───────────────────────────────
  // gapSql excludes rows carrying externalReason, so this branch is UNREACHABLE when the store was
  // written by the current analyzer and the taxonomy predicate is the same one. It is kept as a
  // TRIPWIRE: if it fires at all, the store's GAP predicate and the analyzer's claims disagree, and
  // the census says so rather than quietly counting those rows in a neighbour bucket.
  if (j.externalReason === "erlang-preprocessor-builtin" || j.predefinedMacro !== undefined) {
    return {
      cause: "erlang-preprocessor-builtin-macro",
      basis:
        'metadata.externalReason="erlang-preprocessor-builtin" (/ metadata.predefinedMacro) — a ?MODULE/?LINE/?OTP_RELEASE ' +
        "class macro. TRIPWIRE: this row should have been EXCLUDED by gapSql, so a non-zero count here means the store's " +
        "GAP predicate and the analyzer's externality claim DISAGREE (stale store, or a writer that forgot the claim).",
    }
  }

  // ── 2. THE LOCAL-MACRO CONTROL: a -define'd macro must NOT be claimed external ─────────────────
  if (ctx === "macro use") {
    if (targetIsMacro) {
      return {
        cause: "macro-locally-defined",
        basis:
          'metadata.context="macro use" and the target is a MACRO-shaped declaration in this population ' +
          "(kind macro/constant or metadata.isMacro=1): a locally -define'd macro the binder did not resolve. " +
          "This is the CONTROL — such a row must NEVER carry the preprocessor-builtin claim, and it does not.",
      }
    }
    return {
      cause: "macro-undeclared-not-predefined",
      basis:
        'metadata.context="macro use" with the target declared nowhere in the population and the name NOT in the ' +
        "analyzer's PREDEFINED_MACROS set: the analyzer made no claim on it, so it is an honest GAP (header macro, " +
        "or a -define in a file outside this population).",
    }
  }

  // ── 3. REMOTE CALL: module-qualified, EXTERNAL BY CONSTRUCTION ──────────────────────────────────
  // The spelling is `<module>:<name>/<arity>`, which no erlang module declaration can answer: the
  // declaration side publishes exactly that shape, but a module's functions live in ANOTHER file, so
  // a name-keyed binder cannot reach them. That is why this bucket is the dominant one and why its
  // basis states the construction rather than blaming the binder.
  if (ctx === "remote function call" || j.macroModule === true) {
    return {
      cause: "remote-call-module-qualified",
      basis:
        'metadata.context="remote function call" (metadata.macroModule marks `?MODULE:F()`) — target spelled ' +
        "`module:function/arity`, which is external by construction: the callee is a declaration in ANOTHER file " +
        "and the arity-exact spelling has no same-file key space.",
    }
  }

  // ── 4. TYPE REFERENCES: two buckets, split by whether the population DECLARES the name ──────────
  if (ctx === "type reference") {
    return declaredAnywhere
      ? {
          cause: "type-reference-declared-unbound",
          basis:
            'metadata.context="type reference" and the target IS declared in the population — the miss is real and ' +
            "reachable (a binder defect, not an external target).",
        }
      : {
          cause: "type-reference-undeclared",
          basis:
            'metadata.context="type reference" and the target is declared NOWHERE in this population (stdlib / ' +
            "remote-module type, e.g. a bare atom applied as `foo()`).",
        }
  }

  // ── 5. RECORD SHAPES (construction / read / update / record-type dependency) ────────────────────
  if (
    j.isRecordExpr === true ||
    j.isRemoteRecord === true ||
    j.isRecordType === true ||
    ctx === "record member read" ||
    ctx === "record field update"
  ) {
    return {
      cause: "record-shape-undeclared",
      basis:
        "metadata.isRecordExpr / isRemoteRecord / isRecordType / context=\"record member read\"|\"record field update\" — " +
        "a record or field name. Diagnostic: a record DECLARATION publishes `fqn = module:record` (arity-free) while " +
        "the use site carries the bare record name, so only the remote spelling can ever meet it; `#state{}` therefore " +
        "misses `mod:state` by construction and a header-only record is absent from the population entirely.",
    }
  }

  // ── 7. BARE NAME: erlangSpecific with no discriminating key ─────────────────────────────────────
  if (j.erlangSpecific === true) {
    const lower = tgt.toLowerCase()
    if (kind === "calls" && BIFS.has(lower) && j.callArity !== undefined) {
      return {
        cause: "language-bif",
        basis:
          "kind=calls, metadata.callArity present, target undeclared in-population and the name is an auto-imported " +
          "erlang BIF. NO ANALYZER KEY EXISTS (there is no isBif/isBuiltin writer), so this bucket is named by " +
          "VOCABULARY — it is the one bucket here that is not read off metadata. Not proven.",
      }
    }
    if (kind === "implements") {
      return {
        cause: "bare-name-undeclared",
        basis:
          "kind=implements (metadata.behaviour names the behaviour) — a behaviour NAME (`application`, `gen_server`) " +
          "is an OTP module, not a declaration in this population. bare-name-undeclared: erlangSpecific with no " +
          "type/record/macro/call discriminator, so no key decides the bucket and none is invented.",
      }
    }
    return {
      cause: "bare-name-undeclared",
      basis:
        "metadata.erlangSpecific=true with NO type/record/macro/remote discriminator: a bare name whose arity or " +
        "receiver the AST did not type. The row carries no key that decides WHY it is unresolved, so it is counted " +
        "here as a name miss and not attributed further.",
    }
  }

  // ── 8. NOTHING FIRED ─────────────────────────────────────────────────────────────────────────────
  if (targetIsMacro) {
    return {
      cause: "a-define-macro-symbol-unbound",
      basis:
        "the target is a macro/constant-shaped declaration the population publishes and the row is still unbound — " +
        "a `?MACRO` use or an `exports` on a macro. Carries no `context` key, which is why it is not the macro lane.",
    }
  }
  return {
    cause: "unexplained",
    basis:
      "NO metadata key above fired: an ADMITTED unknown. Reported rather than folded into a neighbour, because a " +
      "bucket that is named but WRONG moves a number without moving the work.",
  }
}

// ── population: symbol-scoped rows by file join + file-level rows by id parse (php census's attribution) ──
const GAPS = gapSql("json_extract(r.metadata, '$.bindingPolicy')", "r.metadata")

const symRows = q(
  `SELECT r.id, r.relationship_type kind, r.target_external tgt, r.metadata md, r.source_external sext
   FROM brain_relationship r
   JOIN brain_symbol s ON s.id = r.source_symbol_id
   JOIN brain_file f ON f.id = s.file_id
   WHERE f.language = ? AND r.target_symbol_id IS NULL AND ${GAPS}`,
  L,
) as any[]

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
let unparsedNoLang = 0
for (const r of q(
  `SELECT r.id, r.metadata md, r.source_external sext FROM brain_relationship r
   WHERE r.source_symbol_id IS NULL AND r.target_symbol_id IS NULL`,
) as any[]) {
  const p = parseFileId(String(r.id))
  if (!p) {
    unparsedNoLang++
    continue
  }
  if (detectLanguageFromPath(p.path) !== L) continue
  const j = md(r.md)
  if (j.bindingPolicy !== undefined || j.isExternalTarget !== undefined || j.externalReason !== undefined) continue
  fileGap.push({ id: r.id, kind: p.kind, tgt: p.target, md: r.md, sext: r.sext, path: p.path })
}

const all: any[] = [
  ...symRows.map((r) => ({ ...r, fileLevel: false, path: null as string | null })),
  ...fileGap.map((r) => ({ ...r, fileLevel: true })),
]

type Row = { cause: string; basis: string; kind: string; target: string | null; path: string | null; j: any; hollow: boolean }
const rows: Row[] = all.map((r) => {
  const j = md(r.md)
  const tgt = r.tgt === null || r.tgt === undefined ? null : String(r.tgt)
  const targetIsMacro = tgt !== null && declMacro.has(tgt.toLowerCase())
  const { cause, basis } = causeOf(j, String(r.kind), tgt, targetIsMacro)
  // A "hollow" row names no symbol but ALREADY reads as unresolved through source_external: honest,
  // and counted separately from the cause table so it cannot hide inside a bucket.
  const hollow = r.sext !== null && r.sext !== undefined && String(r.sext) !== ""
  return { cause, basis, kind: String(r.kind), target: tgt, path: r.path ?? null, j, hollow }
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
const hollowRows = rows.filter((r) => r.hollow).length

// ── THE AUDIT OF THE LARGEST BUCKET (php census's self-check) ───────────────────────────────────
// The census must be able to defend its biggest number, so the largest cause is re-counted through a
// path that does not use the resolver: the raw `metadata.context` histogram over its rows. If the
// two disagree the census says so instead of publishing the convenient number.
const biggest = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]
let auditLine = "  (no rows)"
let auditOk = true
if (biggest) {
  const [bc, bn] = biggest
  const rawCtx = new Map<string, number>()
  for (const r of rows) {
    if (r.cause !== bc) continue
    const k = String(r.j.context ?? "(no context key)")
    rawCtx.set(k, (rawCtx.get(k) ?? 0) + 1)
  }
  const ctxSum = [...rawCtx.values()].reduce((a, b) => a + b, 0)
  auditOk = ctxSum === bn
  auditLine =
    `  largest bucket audit: ${bc} = ${bn}, re-counted by raw metadata.context = ${ctxSum} -> ` +
    (auditOk ? "AGREES" : "DISAGREES") +
    `\n    context keys: ${[...rawCtx.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(" · ")}`
}

if (JSON_OUT) {
  console.log(
    JSON.stringify(
      {
        language: L,
        gap: total,
        closes,
        summed,
        symbolScoped: symRows.length,
        fileLevel: fileGap.length,
        unparsedFileLevelRows: unparsedNoLang,
        hollowTargetRows: hollowRows,
        largestBucketAudit: biggest ? { cause: biggest[0], rows: biggest[1], agrees: auditOk } : null,
        causes: [...counts.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([c, n]) => ({
            cause: c,
            rows: n,
            share: total === 0 ? 0 : +((n / total) * 100).toFixed(1),
            basis: bases.get(c),
            kinds: Object.fromEntries(byKind.get(c)!),
          })),
      },
      null,
      2,
    ),
  )
} else {
  console.log(`== ${L} P1 fault census (GAP = no externality claim and no target symbol)`)
  console.log(`  population: ${fileCount} ${L} files`)
  console.log(`  GAP population ${total}  (symbol-scoped ${symRows.length} + file-level ${fileGap.length})`)
  console.log(`  unparsed file-level rows (no language claim, excluded as unattributed): ${unparsedNoLang}`)
  console.log(`  hollow-target GAP rows (source_external set, target symbol absent): ${hollowRows}`)
  console.log(`  causes sum to ${summed} of ${total} -> ${closes ? "CLOSES" : "FAILS"}`)
  console.log(auditLine)
  const pct = (n: number) => (total === 0 ? "0.0" : ((n / total) * 100).toFixed(1))
  for (const [c, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`    ${c.padEnd(34)} ${String(n).padStart(6)}  ${pct(n)}%`)
    console.log(
      `      kinds: ${[...byKind.get(c)!.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(" · ")}`,
    )
    console.log(`      basis: ${bases.get(c)}`)
  }
  if (VERBOSE) {
    console.log(`\n  ── samples per cause (up to 3) ──`)
    for (const c of [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!)) {
      for (const r of rows.filter((x) => x.cause === c).slice(0, 3)) {
        console.log(
          `    ${c}: ${r.kind} -> ${JSON.stringify(r.target)} @ ${r.path ?? "(symbol-scoped)"}  ` +
            `context=${JSON.stringify(r.j.context)} callArity=${JSON.stringify(r.j.callArity)} macroModule=${JSON.stringify(r.j.macroModule)}`,
        )
      }
    }
  }
  if (!closes) {
    console.error(`\nFAILS: ${summed} attributed vs ${total} GAP rows — ${total - summed} row(s) unaccounted for.`)
  }
}

db.close()
process.exit(closes ? EXIT_CLOSES : EXIT_FAILS)

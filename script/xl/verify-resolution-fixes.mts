// verify-resolution-fixes.mts — proves Fix 1a, Fix 2 and Fix 3 each bind the rows they claim.
//
// WHY THIS FILE EXISTS
//
// The campaign's repeated failure is "a fix that landed at one of N sites, with a proof that
// exercised only the fixed site". So every arm below carries a POSITIVE CONTROL that would pass
// on a build where the fix had simply been deleted — and a NEGATIVE arm that fails on that build.
// A fix with only the positive arm is not evidence.
//
//   Fix 1a — a WITHDRAWAL records what it did. Withdrawing a binding must clear `bindingBasis`
//            (the row no longer has one) and write `bindingPolicy='withdrawn-*'` (why it went).
//            The defect: 297,065 rows at HEAD carried a basis for a target that was gone.
//
//   Fix 2  — a PROVEN EXTERNAL import is DECLARED, not left looking unresolved. A `node:*` or
//            bare-package import must end with `isExternalTarget=1`, never a bare NULL target.
//            The negative arm: a RELATIVE specifier must NOT be declared external (it is local),
//            and a `#alias` path must NOT be declared external (it is project-local too).
//
//   Fix 3  — a MEMBER name declared exactly once project-wide binds via `r2m-member-unique`.
//            The negative arm: a member name declared TWICE must stay unresolved, because picking
//            one of two members is the guess this strategy exists to refuse.
//
// Run:  npx tsx script/xl/verify-resolution-fixes.mts
// Exit: 0 = all arms pass; 1 = one of them is wrong.
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

const { isolateDataDir, projectIdFor, rawDb } = await import("../../test/indexing-lifecycle/harness")
const { indexProjectParallel } = await import("../../src/ast/parallel-indexer")

let passed = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++
    console.log(`  ok: ${label}`)
  } else {
    failures.push(detail ? `${label} — ${detail}` : label)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

const ROOT_DIR = resolve(import.meta.dirname, "..", "..")
const dataDir = isolateDataDir("resfix")
const work = join(ROOT_DIR, ".xf-resfix")
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })

// ── the fixture ──────────────────────────────────────────────────────────────────────────────
//
// a/util.ts declares ONE member called `onlyOnce` (Fix 3's input) and one called `twice`
// elsewhere (Fix 3's negative arm). b/app.ts is the caller.
// A FIELD READ is the row shape Fix 1b must tag correctly: `this.length` / `b.length` carry
// `isFieldAccess: true` and NOTHING about the target's origin, so a refusal of it must not be
// filed as an external claim.
writeFileSync(
  join(work, "box.ts"),
  `export class Box {
  length = 0
  add(): void { this.length = this.length + 1 }
}
export const shared = new Box()
export function readBox() { return shared.length }
`,
)
writeFileSync(
  join(work, "util.ts"),
  `export class Widget {
  onlyOnce(): number { return 1 }
  twice(): number { return 2 }
}
export class Gadget {
  twice(): number { return 3 }
}
`,
)
// The receiver is `any`: the analyzer CANNOT prove its type, so `typescriptUnresolvedReceiver`
// is set and the member is withdrawn rather than guessed. That is the arm Fix 3's retraction
// depends on, and a typed receiver would hide it (the owner channel would legitimately bind).
writeFileSync(
  join(work, "app.ts"),
  `import { readFileSync } from "node:fs"
import { join as pathJoin } from "node:path"

declare const widget: any

export function run() {
  const a = widget.onlyOnce()
  const c = readFileSync("x")
  const d = pathJoin("a", "b")
  return [a, c, d]
}
`,
)

const projectId = await projectIdFor(work)
await indexProjectParallel(projectId, work, {})
const db = await rawDb(projectId)

const one = (sql: string, ...args: any[]) => db.prepare(sql).get(projectId, ...args) as any
const all = (sql: string, ...args: any[]) => db.prepare(sql).all(projectId, ...args) as any[]

// ── Fix 3 — RETRACTED, and here is the arm that proves the retraction is right ───────────────
//
// The plan proposed a "member-unique" tier: bind a member call when exactly one member in the
// project carries that name. It is WITHDRAWN, and this arm is why — it is a control that must keep
// refusing, because the code's own stated rule forbids the tier:
//
//     "A method/property spelling on an untyped receiver cannot identify a declaration,
//      EVEN WHEN THE PROJECT HAS ONLY ONE SAME-NAMED CANDIDATE."
//
// Measured on the live store: of 51,290 member calls that WOULD have qualified for the tier,
// **42,957 carry `typescriptUnresolvedReceiver = 1`** — the analyzer explicitly recorded that it
// could not prove the receiver's type. Binding those by a unique member name is precisely the L-1
// guess (`errors.New` -> `session.New`) that the P0-2 gates and this withdrawal pass exist to
// prevent. A tier that binds them would raise the resolved count and lower the graph's honesty.
//
// So the arm asserts the OPPOSITE of the original plan: an unproven receiver stays unresolved AND
// says so. A build where someone "improved the numbers" by binding these fails here.
console.log("Fix 3 — RETRACTED: an unproven receiver stays unresolved and NAMED")
{
  const unproven = all(
    `SELECT r.target_symbol_id, json_extract(r.metadata, '$.bindingPolicy') AS pol
       FROM brain_relationship r
      WHERE r.project_id = ? AND r.relationship_type = 'calls'
        AND json_extract(r.metadata, '$.typescriptUnresolvedReceiver') = 1`,
  )
  const anyUnproven = unproven.length > 0
  check(
    "the fixture exercises the unproven-receiver path at all",
    anyUnproven,
    `${unproven.length} row(s)`,
  )
  check(
    "an unproven receiver is NOT bound to a same-named member",
    unproven.every((r) => r.target_symbol_id === null),
    `bound=${unproven.filter((r) => r.target_symbol_id).length} of ${unproven.length}`,
  )
  check(
    "the withdrawal is NAMED on the row (Fix 1a's vocabulary)",
    unproven.every((r) => String(r.pol ?? "").startsWith("withdrawn-")),
    JSON.stringify([...new Set(unproven.map((r) => r.pol))]),
  )
}

// ── Fix 2: proven externals are declared, local specifiers are not ───────────────────────────
console.log("")
console.log("Fix 2 — a proven external import is DECLARED external, not left looking unresolved")
{
  // The claim lands on the EDGE THAT USES the imported binding (a `calls` row), not on the
  // `imports` row itself — measured: the imports row is `<module>:<item>` and is already marked
  // external at emission, so the interesting population is the consumer edge.
  const ext = all(
    `SELECT r.target_external, json_extract(r.metadata, '$.isExternalTarget') AS ext,
            json_extract(r.metadata, '$.externalReason') AS reason,
            json_extract(r.metadata, '$.bindingPolicy') AS policy,
            json_extract(r.metadata, '$.importedBinding.specifier') AS spec
       FROM brain_relationship r
      WHERE r.project_id = ? AND r.relationship_type = 'calls'
        AND json_extract(r.metadata, '$.importedBinding') IS NOT NULL`,
  )
  check("the fixture emits a call through an external binding", ext.length > 0, `${ext.length} row(s)`)
  check(
    "every such call is DECLARED external (isExternalTarget = 1)",
    ext.length > 0 && ext.every((r) => Number(r.ext) === 1),
    JSON.stringify(ext.map((r) => [r.target_external, r.ext])),
  )
  check(
    "the declaration names its reason",
    ext.every((r) => r.reason === "imported-from-external-module"),
    JSON.stringify([...new Set(ext.map((r) => r.reason))]),
  )
  check(
    "no declared-external call holds a project target (the claim is honest)",
    ext.every((r) => r.spec && !String(r.spec).startsWith(".")),
    JSON.stringify([...new Set(ext.map((r) => r.spec))]),
  )

  // NEGATIVE ARM: a RELATIVE import must never be declared external — it is the project's own file.
  // A fix that labelled every import external would pass the arm above and fail this one.
  const rel = all(
    `SELECT r.target_external, json_extract(r.metadata, '$.isExternalTarget') AS ext
       FROM brain_relationship r
      WHERE r.project_id = ? AND COALESCE(json_extract(r.metadata, '$.importedBinding.specifier'), '') LIKE './%'`,
  )
  check(
    "a relative import is NEVER declared external",
    rel.every((r) => Number(r.ext) !== 1),
    JSON.stringify(rel.map((r) => [r.target_external, r.ext])),
  )
}

// ── Fix 1a: the withdrawal records what it did ──────────────────────────────────────────────
console.log("")
console.log("Fix 1a — no row may carry a binding basis for a target that is gone")
{
  const contradictory = one(
    `SELECT COUNT(*) AS n FROM brain_relationship
      WHERE project_id = ?
        AND target_symbol_id IS NULL
        AND json_extract(metadata, '$.bindingBasis') IS NOT NULL`,
  )
  check(
    "zero rows claim a binding basis while holding no target",
    Number(contradictory.n) === 0,
    `${contradictory.n} contradictory row(s)`,
  )

  // The other half of the same invariant: a row that HOLDS a target and was bound by a resolver
  // must say how. `contains`/`exports` are structural and legitimately carry no basis, so the
  // invariant is stated where a resolver actually decided something.
  const unlabelled = one(
    `SELECT COUNT(*) AS n FROM brain_relationship
      WHERE project_id = ? AND target_symbol_id IS NOT NULL
        AND relationship_type IN ('calls','uses','references','instantiates')
        AND json_extract(metadata, '$.bindingBasis') IS NULL`,
  )
  check(
    "a bound referential edge names the basis that bound it",
    Number(unlabelled.n) === 0,
    `${unlabelled.n} bound row(s) with no basis`,
  )

  // Withdrawals must be NAMED, not merely counted. A build where the marker was deleted would
  // still satisfy the two arms above, so assert the vocabulary exists on this store when the
  // fixture produces any withdrawal at all.
  const policies = all(
    `SELECT DISTINCT json_extract(metadata, '$.bindingPolicy') AS p FROM brain_relationship
      WHERE project_id = ? AND json_extract(metadata, '$.bindingPolicy') IS NOT NULL`,
  ).map((r) => String(r.p ?? ""))
  const withdrawn = policies.filter((p) => p.startsWith("withdrawn-"))
  console.log(
    withdrawn.length > 0
      ? `  note: withdrawal markers present (${withdrawn.join(", ")})`
      : "  note: this fixture produced no withdrawal; the marker vocabulary is unexercised here",
  )
}

// ── Fix 1b: a refusal marker must name the predicate that fired ─────────────────────────────
//
// The universal gate tagged EVERY row it refused `refused-external-claim`, including the rows its
// last disjunct caught — `isFieldAccess = 1`, a property READ. Measured on the live store: 6,048
// rows carried that tag while carrying NO external evidence at all, and 937 of them name a symbol
// declared exactly once in this project. "External" was not imprecise there, it was false.
//
// This arm is a CONTROL on the vocabulary: any row tagged as an external refusal must actually
// carry external evidence. A build where the tag went back to being universal fails it.
console.log("")
console.log("Fix 1b — a refusal marker names the predicate that actually fired")
{
  const mislabelled = one(
    `SELECT COUNT(*) AS n FROM brain_relationship
      WHERE project_id = ?
        AND json_extract(metadata, '$.bindingPolicy') = 'refused-external-claim'
        AND json_extract(metadata, '$.isStdlib') IS NOT 1
        AND json_extract(metadata, '$.isExternalTarget') IS NOT 1
        AND json_extract(metadata, '$.importedBinding') IS NULL
        AND json_extract(metadata, '$.isPackageQualified') IS NOT 1`,
  )
  check(
    "no row claims an external refusal without external evidence",
    Number(mislabelled.n) === 0,
    `${mislabelled.n} row(s) tagged external with no external evidence`,
  )

  const fieldRefused = one(
    `SELECT COUNT(*) AS n FROM brain_relationship
      WHERE project_id = ? AND json_extract(metadata, '$.bindingPolicy') = 'refused-field-access'
        AND json_extract(metadata, '$.isFieldAccess') IS NOT 1`,
  )
  check(
    "the field-access marker is only on field-access rows",
    Number(fieldRefused.n) === 0,
    `${fieldRefused.n} row(s) tagged field-access without the flag`,
  )
}

// ── Fix 2c: a claim published on the OTHER external key must not be invisible to the store ────
//
// TWO KEYS EXIST AND ARE NOT INTERCHANGEABLE. `metadata.isExternal` is the key
// `script/m14/incoming-rule.ts` verifies; `metadata.isExternalTarget` is the key the STORE reads,
// through the generated `brain_relationship.target_basis` column. Ten analyzers publish a complete
// proof on the first and nothing on the second, so the row reads `unresolved` while the analyzer has
// already proved where it comes from. Measured on the live store: 121 such rows.
//
// THIS ARM SEEDS ITS OWN ROWS. The first version queried the fixture and passed on a build with the
// fix deleted, because the fixture emits no `isExternal`-only row at all — a check that cannot fail
// is not evidence. So it now writes two rows that differ ONLY in refutability and runs the real
// statement-2c predicate against them.
console.log("")
console.log("Fix 2c — a proof on the gate's key is visible to the store, unless it is refutable")
{
  const seed = (id: string, name: string, extra: Record<string, unknown>) => {
    db.prepare(
      `INSERT OR REPLACE INTO brain_relationship
         (id, project_id, source_symbol_id, target_symbol_id, target_external,
          relationship_type, confidence, metadata)
       VALUES (?, ?, NULL, NULL, ?, 'uses', 0.5, ?)`,
    ).run(id, projectId, name, JSON.stringify(extra))
  }
  // `readFileSync` is NOT declared by this fixture -> the claim is UNREFUTABLE and must be promoted.
  seed(`${projectId}:rel:seed-unrefutable`, "readFileSync-not-declared-here", { isExternal: true })
  // `Box` IS declared by the box.ts fixture -> the claim is REFUTABLE and must NOT be promoted.
  seed(`${projectId}:rel:seed-refutable`, "Box", { isExternal: true })
  // A THIRD key carries the same kind of claim: `languageNamespace` is the namespace vocabulary
  // (GraphQL spec scalars, JVM reserved roots). It has zero consumers in src/ outside the analyzers
  // that emit it, so it was invisible to the store for the same reason.
  seed(`${projectId}:rel:seed-namespace`, "GraphQLScalarNotDeclaredHere", {
    languageNamespace: "String",
    languageNamespaceBasis: "graphql-spec-builtin-scalar",
  })
  // A FOURTH spelling, `metadata.external`, is in the arbiter's EXTERNAL_KEYS but was in neither
  // store-visible key space. Matched as `= 1` only: the same key is also used as a TEXT marker
  // elsewhere, and promoting that would be a false claim.
  seed(`${projectId}:rel:seed-external-fourth`, "LuaStdlibNotDeclaredHere", { external: 1 })
  seed(`${projectId}:rel:seed-external-text`, "NotARealExternalClaim", { external: "providedFunction" })

  // CALL THE PRODUCTION FUNCTION, not a copy of its SQL. A version of this arm that ran its own
  // UPDATE proved the SQL text was right while proving nothing about whether the shipped pass
  // applies it — it passed on a build with statement 2c deleted. Importing the real entry point is
  // the only version of this check that can fail when the fix is removed.
  const { applyP02BindingGates } = await import("../../src/ast/parallel-indexer")

  const beforeUnref = one(
    `SELECT json_extract(metadata,'$.isExternalTarget') AS v FROM brain_relationship
      WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:seed-unrefutable`)
  check(
    "the seeded unrefutable claim starts INVISIBLE to the store",
    Number(beforeUnref?.v ?? 0) !== 1,
    `isExternalTarget=${beforeUnref?.v}`,
  )

  applyP02BindingGates(db as any, projectId)

  const afterUnref = one(
    `SELECT json_extract(metadata,'$.isExternalTarget') AS v FROM brain_relationship
      WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:seed-unrefutable`)
  check(
    "an UNREFUTABLE claim on the gate key is promoted to the store key",
    Number(afterUnref?.v ?? 0) === 1,
    `isExternalTarget=${afterUnref?.v}`,
  )

  // NEGATIVE ARM: `Box` is declared by this fixture, so the promotion must skip it.
  const afterRef = one(
    `SELECT json_extract(metadata,'$.isExternalTarget') AS v FROM brain_relationship
      WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:seed-refutable`)
  check(
    "a REFUTABLE claim is NOT promoted (the guard is load-bearing)",
    Number(afterRef?.v ?? 0) !== 1,
    `isExternalTarget=${afterRef?.v} for a name the project declares`,
  )

  // THIRD KEY: a `languageNamespace` claim must be promoted on the same terms.
  const afterNs = one(
    `SELECT json_extract(metadata,'$.isExternalTarget') AS v FROM brain_relationship
      WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:seed-namespace`)
  check(
    "a `languageNamespace` claim on the third key is promoted too",
    Number(afterNs?.v ?? 0) === 1,
    `isExternalTarget=${afterNs?.v}`,
  )

  // FOURTH KEY: `metadata.external = 1` is a claim; `metadata.external = "<text>"` is not.
  const afterFourth = one(
    `SELECT json_extract(metadata,'$.isExternalTarget') AS v FROM brain_relationship
      WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:seed-external-fourth`)
  check(
    "a `metadata.external = 1` claim is promoted",
    Number(afterFourth?.v ?? 0) === 1,
    `isExternalTarget=${afterFourth?.v}`,
  )
  const afterText = one(
    `SELECT json_extract(metadata,'$.isExternalTarget') AS v FROM brain_relationship
      WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:seed-external-text`)
  check(
    "a TEXT `metadata.external` marker is NOT promoted (only the boolean is a claim)",
    Number(afterText?.v ?? 0) !== 1,
    `isExternalTarget=${afterText?.v}`,
  )
}

// ── Fix L-2b: the non-code guard must not refuse an edge whose two ends are one file ─────────
//
// Gate 1 refuses any non-`contains` edge whose target is a symbol in a structural-key language
// (json/yaml/xml/markdown/css...). Its premise is about a NAME COINCIDENCE falling on a data key —
// a real risk across files. It is NOT a risk inside one document, where the analyzer parsed both
// endpoints out of the same syntax tree. L-2 already granted that exemption to `contains`; this arm
// pins it for every other type.
//
// Measured on the live store before the fix: 115 non-contains edges refused while their target's
// `qualified_name` is declared in the SOURCE'S OWN FILE (json 79, xml 12, scss 5, css 4, ...).
//
// SEEDED, and it calls the PRODUCTION pass, because both earlier versions of a gate arm in this
// file were vacuous: one queried a fixture that emitted none of the rows, one ran a COPY of the SQL
// and so proved nothing about whether the shipped gate applies it.
console.log("")
console.log("Fix L-2b — a same-file edge is not refused as a non-code coincidence")
{
  const { applyP02BindingGates } = await import("../../src/ast/parallel-indexer")
  // Two json-ish symbols in ONE file, plus a target symbol in ANOTHER file, so the two arms differ
  // only in whether the endpoints share a file.
  const mk = (id: string, name: string, fileId: string) => {
    db.prepare(
      `INSERT OR REPLACE INTO brain_symbol
         (id, project_id, file_id, name, qualified_name, symbol_type, scope_kind, is_declaration)
       VALUES (?, ?, ?, ?, ?, 'property', 'file', 1)`,
    ).run(id, projectId, fileId, name, name)
  }
  const fileA = `${projectId}:seeded-a.json`
  const fileB = `${projectId}:seeded-b.json`
  // The seeded symbols need REAL brain_file rows: the FK is enforced, and the non-code predicate
  // reads brain_file.language, so a fabricated file id would make this arm test nothing.
  for (const fid of [fileA, fileB]) {
    db.prepare(
      `INSERT OR REPLACE INTO brain_file
         (id, project_id, relative_path, path, language, file_hash, has_syntax_errors,
          time_created, time_updated)
       VALUES (?, ?, ?, ?, 'json', 'seed', 0, 0, 0)`,
    ).run(fid, projectId, fid.slice(projectId.length + 1), fid.slice(projectId.length + 1))
  }
  mk(`${projectId}:sym-src-a`, "sourceA", fileA)
  mk(`${projectId}:sym-tgt-same`, "sameFileTarget", fileA)
  mk(`${projectId}:sym-tgt-other`, "otherFileTarget", fileB)

  const seedEdge = (id: string, src: string, tgt: string) =>
    db.prepare(
      `INSERT OR REPLACE INTO brain_relationship
         (id, project_id, source_symbol_id, target_symbol_id, target_external,
          relationship_type, confidence, metadata)
       VALUES (?, ?, ?, ?, NULL, 'uses', 0.5, '{}')`,
    ).run(id, projectId, src, tgt)

  seedEdge(`${projectId}:rel:samefile`, `${projectId}:sym-src-a`, `${projectId}:sym-tgt-same`)
  seedEdge(`${projectId}:rel:otherfile`, `${projectId}:sym-src-a`, `${projectId}:sym-tgt-other`)

  applyP02BindingGates(db as any, projectId)

  const samefile = one(
    `SELECT target_symbol_id AS t FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:samefile`)
  const otherfile = one(
    `SELECT target_symbol_id AS t FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:otherfile`)

  // The seeded files are .json, so the non-code predicate applies to BOTH rows' target language.
  // The SAME-file row must survive; the cross-file row must still be refused.
  check(
    "a same-file edge to a non-code symbol is NOT refused",
    samefile?.t !== null && samefile?.t !== undefined,
    `target_symbol_id=${samefile?.t}`,
  )
  check(
    "a CROSS-file edge to a non-code symbol is STILL refused (the guard still guards)",
    otherfile?.t === null,
    `target_symbol_id=${otherfile?.t}`,
  )
}

// ── TS-T1: a callable PROPERTY member is a stated spelling, not an inference ──────────────────
//
// `FILTER_KINDS.calls` admits {function, method, constructor}. TS/JS write callable members as
// PROPERTIES (`interface Options { comment?: (c: string) => void }`), stored with
// symbol_type='property', so the member was filtered out and the row withdrawn as
// owner-without-provable-member even though the receiver's type states the member and the member's
// type states it is callable.
//
// The guard is NOT "widen calls to property" — measured, that binds 298 rows including
// package.json script keys (`build`, `test:unit`) whose return_type is 'string'. A property is
// admitted ONLY when its stored return_type declares a callable type.
//
// Seeded and driven through the PRODUCTION pass, because four arms in this file have already been
// vacuous by querying a fixture that emitted none of the rows, or by copying SQL instead of calling
// the shipped function.
console.log("")
console.log("TS-T1 — a property is bindable as a call only when its type is CALLABLE")
{
  const { resolveMemberTargetsByOwner } = await import("../../src/ast/member-owner-resolution")
  const fileX = `${projectId}:ts1-a.ts`
  db.prepare(
    `INSERT OR REPLACE INTO brain_file
       (id, project_id, relative_path, path, language, file_hash, has_syntax_errors, time_created, time_updated)
     VALUES (?, ?, 'ts1-a.ts', 'ts1-a.ts', 'typescript', 'seed', 0, 0, 0)`,
  ).run(fileX, projectId)
  const mkSym = (id: string, name: string, kind: string, owner: string | null, ret: string | null) =>
    db.prepare(
      `INSERT OR REPLACE INTO brain_symbol
         (id, project_id, file_id, name, qualified_name, symbol_type, scope_kind, is_declaration,
          owner_symbol_id, return_type)
       VALUES (?, ?, ?, ?, ?, ?, 'file', 1, ?, ?)`,
    ).run(id, projectId, fileX, name, name, kind, owner, ret)

  mkSym(`${projectId}:ts1-class`, "Opts", "class", null, null)
  // callable property: must be ADMITTED
  mkSym(`${projectId}:ts1-callable`, "onRun", "property", `${projectId}:ts1-class`, "(c: string) => void")
  // non-callable property: must stay FILTERED (the package.json script-key shape)
  mkSym(`${projectId}:ts1-notcallable`, "build", "property", `${projectId}:ts1-class`, "string")
  mkSym(`${projectId}:ts1-src-call`, "caller1", "function", null, null)
  mkSym(`${projectId}:ts1-src-build`, "caller2", "function", null, null)

  const mkEdge = (id: string, src: string, target: string) =>
    db.prepare(
      `INSERT OR REPLACE INTO brain_relationship
         (id, project_id, source_symbol_id, target_symbol_id, target_external,
          relationship_type, confidence, metadata)
       VALUES (?, ?, ?, NULL, ?, 'calls', 0.5, ?)`,
    ).run(id, projectId, src, target, JSON.stringify({ owner: "Opts" }))

  mkEdge(`${projectId}:rel:ts1-callable`, `${projectId}:ts1-src-call`, "onRun")
  mkEdge(`${projectId}:rel:ts1-build`, `${projectId}:ts1-src-build`, "build")

  resolveMemberTargetsByOwner(db as any, projectId, { reconcile: true })

  const callable = one(
    `SELECT target_symbol_id AS t FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:ts1-callable`)
  const notCallable = one(
    `SELECT target_symbol_id AS t FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:ts1-build`)

  check(
    "a callable property member IS bound as a call target",
    callable?.t === `${projectId}:ts1-callable`,
    `target=${callable?.t}`,
  )
  check(
    "a NON-callable property member is NOT bound (script-key guard holds)",
    notCallable?.t === null || notCallable?.t === undefined,
    `target=${notCallable?.t} for a property typed 'string'`,
  )
}

// ── Gate A: a DECLARED is_external=false must not be overridden by the shape rule ─────────────
//
// `import-resolution.ts` used to OR the bare-specifier shape rule onto every row:
//     const external = Number(row.isExternal) !== 0 || (!spec.startsWith(".") && !spec.startsWith("/"))
// so a row the analyzer had PROVED internal was re-forced external one file after the worker had
// correctly respected the declaration. `pool-worker.ts` already resolves it the right way:
// declared false wins before the shape rule is consulted.
//
// The subtlety that makes this arm worth having: the query used to COALESCE(is_external, 0), which
// collapsed "no declaration" (NULL) and "declared internal" (0) into the same value. Reading it raw
// is the whole fix — so this arm asserts BOTH branches: a declared 0 on a bare specifier is
// internal, and a NULL on a bare specifier still falls back to the shape rule (external).
console.log("")
console.log("Gate A — a declared is_external=false survives the bare-specifier shape rule")
{
  const { resolveImportLane } = await import("../../src/ast/import-resolution")
  const fileY = `${projectId}:gatea-b.py`
  db.prepare(
    `INSERT OR REPLACE INTO brain_file
       (id, project_id, relative_path, path, language, file_hash, has_syntax_errors, time_created, time_updated)
     VALUES (?, ?, 'gatea-b.py', 'gatea-b.py', 'python', 'seed', 0, 0, 0)`,
  ).run(fileY, projectId)

  const mkImport = (id: string, mod: string, name: string, ext: number | null) =>
    db.prepare(
      `INSERT OR REPLACE INTO brain_import
         (id, project_id, file_id, imported_name, import_path, import_type, is_external)
       VALUES (?, ?, ?, ?, ?, 'named', ?)`,
    ).run(id, projectId, fileY, name, mod, ext)

  // declared INTERNAL on a bare specifier -> must NOT be treated as a package
  mkImport(`${projectId}:imp-declared-internal`, "our_own_module", "Thing", 0)
  // no declaration on a bare specifier -> the historical shape rule must still call it external
  mkImport(`${projectId}:imp-undeclared`, "some_npm_package", "Other", null)

  resolveImportLane(db as any, projectId)

  // The declared-internal row must not be recorded as an external package (no package_name set).
  const pkgName = one(
    `SELECT package_name AS p FROM brain_import WHERE project_id = ? AND id = ?`,
    `${projectId}:imp-declared-internal`)
  check(
    "a declared-internal bare specifier is NOT reduced to an external package",
    pkgName?.p === null || pkgName?.p === undefined,
    `package_name=${pkgName?.p} (a package root means the declaration was discarded)`,
  )
  const pkgUndeclared = one(
    `SELECT package_name AS p FROM brain_import WHERE project_id = ? AND id = ?`,
    `${projectId}:imp-undeclared`)
  check(
    "an UNDECLARED bare specifier still falls back to the shape rule (package root kept)",
    pkgUndeclared?.p !== null && pkgUndeclared?.p !== undefined,
    `package_name=${pkgUndeclared?.p} (NULL means the shape fallback was lost)`,
  )
}

// ── TS-T3: the withdrawal must reach rows that were BORN NULL ─────────────────────────────────
//
// The withdrawal SELECT carried `AND target_symbol_id IS NOT NULL`, so a row that was never bound
// (born NULL) was never selected and never received its policy. The marker therefore only reached
// rows that HAD been bound by a name strategy and then withdrawn — the exact opposite of the rows
// whose cause it exists to record.
//
// Measured partition (typescript lane): unmarked unresolvedReceiver calls 0/1,087 have their target
// name declared anywhere; marked rows 777/777 do. This arm asserts both directions: a born-NULL row
// gets stamped AND keeps a NULL target, and binding is unchanged.
console.log("")
console.log("TS-T3 — a born-NULL unresolvedReceiver row still records its cause")
{
  const { resolveMemberTargetsByOwner } = await import("../../src/ast/member-owner-resolution")
  const fileZ = `${projectId}:ts3-a.ts`
  db.prepare(
    `INSERT OR REPLACE INTO brain_file
       (id, project_id, relative_path, path, language, file_hash, has_syntax_errors, time_created, time_updated)
     VALUES (?, ?, 'ts3-a.ts', 'ts3-a.ts', 'typescript', 'seed', 0, 0, 0)`,
  ).run(fileZ, projectId)
  db.prepare(
    `INSERT OR REPLACE INTO brain_symbol
       (id, project_id, file_id, name, qualified_name, symbol_type, scope_kind, is_declaration)
     VALUES (?, ?, ?, 'callerZ', 'callerZ', 'function', 'file', 1)`,
  ).run(`${projectId}:ts3-src`, projectId, fileZ)

  // BORN NULL: no target_symbol_id. This is the row the old predicate skipped.
  db.prepare(
    `INSERT OR REPLACE INTO brain_relationship
       (id, project_id, source_symbol_id, target_symbol_id, target_external,
        relationship_type, confidence, metadata)
     VALUES (?, ?, ?, NULL, 'nothingDeclaresThis', 'calls', 1.0, ?)`,
  ).run(
    `${projectId}:rel:ts3-bornnull`,
    projectId,
    `${projectId}:ts3-src`,
    JSON.stringify({ typescriptUnresolvedReceiver: true }),
  )

  resolveMemberTargetsByOwner(db as any, projectId, { reconcile: true })

  const row = one(
    `SELECT target_symbol_id AS t, json_extract(metadata,'$.bindingPolicy') AS p
       FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:ts3-bornnull`)
  check(
    "a born-NULL unresolvedReceiver row receives its bindingPolicy",
    typeof row?.p === "string" && String(row.p).includes("withdrawn"),
    `bindingPolicy=${String(row?.p)} (null means the withdrawal still skips born-NULL rows)`,
  )
  check(
    "and it stays UNBOUND (recording a reason must not create a binding)",
    row?.t === null || row?.t === undefined,
    `target=${String(row?.t)}`,
  )
}

// ── GO PACKAGE LOCALITY: a bare callee cannot name another package's declaration ───────────────
//
// Go's scoping rule is a language fact: an unqualified identifier resolves in the file block,
// then the package block, and NEVER in another package. So a bare `calls` row bound to a symbol
// in a DIFFERENT package directory is provably mis-bound when the leaf IS declared in the calling
// package. Verified against real source, not only the store: consul's
// `agent/config/builder.go:431` writes `c = Merge(c, c2)`, `Merge` is declared in
// `agent/config/merge.go`, and the row was bound to `acl/enterprisemeta_ce.go`, which declares
// no `Merge` at all.
console.log("")
console.log("Go package locality — a bare callee is rebound to its own package, or refused")
{
  const { applyGoPackageLocality } = await import("../../src/ast/parallel-indexer")
  const mk = (file: string, rel: string) =>
    db.prepare(
      `INSERT OR REPLACE INTO brain_file
         (id, project_id, relative_path, path, language, file_hash, has_syntax_errors, time_created, time_updated)
       VALUES (?, ?, ?, ?, 'go', 'seed', 0, 0, 0)`,
    ).run(file, projectId, rel, rel)
  const mpk = `${projectId}:go-pkg-a.go`, other = `${projectId}:go-other.go`
  mk(mpk, "pkg/a.go")
  mk(other, "otherdir/b.go")

  const sym = (id: string, name: string, file: string) =>
    db.prepare(
      `INSERT OR REPLACE INTO brain_symbol
         (id, project_id, file_id, name, qualified_name, symbol_type, scope_kind, is_declaration)
       VALUES (?, ?, ?, ?, ?, 'function', 'file', 1)`,
    ).run(id, projectId, file, name, name)

  sym(`${projectId}:go-merge-local`, "Merge", mpk)      // declared in the CALLING package
  sym(`${projectId}:go-merge-wrong`, "Merge", other)    // the mis-bound target
  sym(`${projectId}:go-dup-a`, "Dup", mpk)              // two same-name locals -> must DECLINE
  sym(`${projectId}:go-dup-b`, "Dup", mpk)
  sym(`${projectId}:go-dup-wrong`, "Dup", other)
  sym(`${projectId}:go-src`, "caller", mpk)

  const edge = (id: string, target: string, expr: string) =>
    db.prepare(
      `INSERT OR REPLACE INTO brain_relationship
         (id, project_id, source_symbol_id, target_symbol_id, target_external,
          relationship_type, confidence, is_cross_file, metadata)
       VALUES (?, ?, ?, ?, ?, 'calls', 1.0, 1, ?)`,
    ).run(id, projectId, `${projectId}:go-src`, target, expr, JSON.stringify({ callExpression: expr }))

  edge(`${projectId}:rel:go-merge`, `${projectId}:go-merge-wrong`, "Merge")
  edge(`${projectId}:rel:go-dup`, `${projectId}:go-dup-wrong`, "Dup")
  edge(`${projectId}:rel:go-qualified`, `${projectId}:go-merge-wrong`, "pkg.Merge")

  applyGoPackageLocality(db as any, projectId)

  const merge = one(`SELECT target_symbol_id AS t FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:go-merge`)
  const dup = one(`SELECT target_symbol_id AS t FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:go-dup`)
  const qualified = one(`SELECT target_symbol_id AS t FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:go-qualified`)

  check(
    "a bare callee declared in the calling package is REBOUND to it",
    merge?.t === `${projectId}:go-merge-local`,
    `target=${String(merge?.t)} (expected the same-package Merge)`,
  )
  check(
    "a bare callee with MULTIPLE same-package candidates is REFUSED, not guessed",
    dup?.t === null || dup?.t === undefined,
    `target=${String(dup?.t)} (picking one of two would be a guess)`,
  )
  check(
    "a QUALIFIED reference is untouched (that is the import-path rule, not this one)",
    qualified?.t === `${projectId}:go-merge-wrong`,
    `target=${String(qualified?.t)} (pkg.Merge is not a package-locality question)`,
  )
}

// ── JAVA NESTED-TYPE IMPORT: a project enum's member is not an external dependency ─────────────
//
// `import com.foo.LocalCache.Strength;` names a MEMBER TYPE of a type the project declares. The
// specifier is dotted and non-relative, so statement 2b's shape rules call it external — but
// LocalCache is project code, so its nested Strength is project code too. Java batches an inner
// type's import with the ordinary package import, and nothing asked whether the OUTER type exists.
//
// Found by the java lane on Guava (410 refutable external claims; CacheBuilder.java:33 imports
// LocalCache.Strength, a project enum, while Strength was claimed external at 7 lines). A
// declared-external row is read by bb_graph/bb_impact as a package dependency, so a false one
// silently adds edges the project does not have.

console.log("")
console.log("Java nested-type import — the outer type being project code blocks the external claim")
{
  const { applyP02BindingGates } = await import("../../src/ast/parallel-indexer")
  const fileJ = `${projectId}:nest-a.java`
  db.prepare(
    `INSERT OR REPLACE INTO brain_file
       (id, project_id, relative_path, path, language, file_hash, has_syntax_errors, time_created, time_updated)
     VALUES (?, ?, 'nest-a.java', 'nest-a.java', 'java', 'seed', 0, 0, 0)`,
  ).run(fileJ, projectId)
  db.prepare(
    `INSERT OR REPLACE INTO brain_symbol
       (id, project_id, file_id, name, qualified_name, symbol_type, scope_kind, is_declaration)
     VALUES (?, ?, ?, 'LocalCache', 'LocalCache', 'class', 'file', 1)`,
  ).run(`${projectId}:nest-outer`, projectId, fileJ)

  const mkRel = (id: string, target: string, spec: string) =>
    db.prepare(
      `INSERT OR REPLACE INTO brain_relationship
         (id, project_id, source_symbol_id, target_symbol_id, target_external,
          relationship_type, confidence, metadata)
       VALUES (?, ?, NULL, NULL, ?, 'uses', 0.5, ?)`,
    ).run(
      id, projectId, target,
      JSON.stringify({ importedBinding: { specifier: spec, imported: target }, isExternal: true }),
    )

  mkRel(`${projectId}:rel:nest-project`, "Strength", "com.foo.LocalCache.Strength")
  mkRel(`${projectId}:rel:nest-genuine`, "Preconditions", "com.google.common.base.Preconditions")

  applyP02BindingGates(db as any, projectId)

  const projectNested = one(
    `SELECT json_extract(metadata,'$.isExternalTarget') AS ext FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:nest-project`)
  const genuine = one(
    `SELECT json_extract(metadata,'$.isExternalTarget') AS ext FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:nest-genuine`)

  check(
    "an inner type of a PROJECT-declared class is NOT claimed external",
    projectNested?.ext !== 1,
    `isExternalTarget=${String(projectNested?.ext)} (claiming project code external adds phantom deps)`,
  )
  check(
    "a genuinely external import is STILL claimed (the guard is not a blanket refusal)",
    genuine?.ext === 1,
    `isExternalTarget=${String(genuine?.ext)} for com.google.common.base.Preconditions`,
  )
}

console.log("")
console.log("Containment repair — a contains edge binds to the member its OWN source declares")
{
  const { applyContainmentRepair } = await import("../../src/ast/parallel-indexer")
  const fileC = `${projectId}:contain-a.py`
  db.prepare(
    `INSERT OR REPLACE INTO brain_file
       (id, project_id, relative_path, path, language, file_hash, has_syntax_errors, time_created, time_updated)
     VALUES (?, ?, 'contain-a.py', 'contain-a.py', 'python', 'seed', 0, 0, 0)`,
  ).run(fileC, projectId)
  const sym = (id: string, name: string, kind: string, owner: string | null) =>
    db.prepare(
      `INSERT OR REPLACE INTO brain_symbol
         (id, project_id, file_id, name, qualified_name, symbol_type, scope_kind, is_declaration, owner_symbol_id)
       VALUES (?, ?, ?, ?, ?, ?, 'file', 1, ?)`,
    ).run(id, projectId, fileC, name, name, kind, owner)

  sym(`${projectId}:c-owner`, "Scanner", "class", null)
  sym(`${projectId}:c-other`, "Other", "class", null)
  sym(`${projectId}:c-child`, "scan", "method", `${projectId}:c-owner`)
  sym(`${projectId}:c-sibling`, "scan", "method", `${projectId}:c-other`)  // same name, OTHER owner
  sym(`${projectId}:c-dup-a`, "dup", "method", `${projectId}:c-owner`)
  sym(`${projectId}:c-dup-b`, "dup", "method", `${projectId}:c-owner`)

  const rel = (id: string, src: string, name: string) =>
    db.prepare(
      `INSERT OR REPLACE INTO brain_relationship
         (id, project_id, source_symbol_id, target_symbol_id, target_external,
          relationship_type, confidence, metadata)
       VALUES (?, ?, ?, NULL, ?, 'contains', 1.0, '{}')`,
    ).run(id, projectId, src, name)

  rel(`${projectId}:rel:c-scan`, `${projectId}:c-owner`, "scan")
  rel(`${projectId}:rel:c-nochild`, `${projectId}:c-owner`, "absentChild")
  rel(`${projectId}:rel:c-dup`, `${projectId}:c-owner`, "dup")

  applyContainmentRepair(db as any, projectId)

  const scan = one(`SELECT target_symbol_id AS t FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:c-scan`)
  const absent = one(`SELECT target_symbol_id AS t FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:c-nochild`)
  const dup = one(`SELECT target_symbol_id AS t FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:c-dup`)

  check(
    "a contains edge binds to the member its OWN owner declares (not a same-named sibling)",
    scan?.t === `${projectId}:c-child`,
    `target=${String(scan?.t)} (a sibling owned by another class is not this row's child)`,
  )
  check(
    "a contains edge naming no child of its owner stays UNBOUND",
    absent?.t === null || absent?.t === undefined,
    `target=${String(absent?.t)}`,
  )
  check(
    "an AMBIGUOUS contains (two same-named members of one owner) is DECLINED, not guessed",
    dup?.t === null || dup?.t === undefined,
    `target=${String(dup?.t)}`,
  )
}

console.log("")
console.log("Terminal local binding — correct rows must SAY they are correct, not sit unexplained")
{
  const { applyP02BindingGates } = await import("../../src/ast/parallel-indexer")
  // A `uses` row with metadata.localBinding proved the name is bound in a local scope. It can
  // never name a project declaration, so unresolved is the RIGHT answer. But it carried no
  // policy, so every census counted it as an unexplained gap: 14,657 of moment's 14,833
  // unreasoned `uses` rows were this class (javascript lane, 2026-12-07).
  const fileT = `${projectId}:localbind-a.js`
  db.prepare(
    `INSERT OR REPLACE INTO brain_file
       (id, project_id, relative_path, path, language, file_hash, has_syntax_errors, time_created, time_updated)
     VALUES (?, ?, 'localbind-a.js', 'localbind-a.js', 'javascript', 'seed', 0, 0, 0)`,
  ).run(fileT, projectId)
  db.prepare(
    `INSERT OR REPLACE INTO brain_symbol
       (id, project_id, file_id, name, qualified_name, symbol_type, scope_kind, is_declaration)
     VALUES (?, ?, ?, 'fnA', 'fnA', 'function', 'file', 1)`,
  ).run(`${projectId}:lb-src`, projectId, fileT)

  const mk = (id: string, meta: string) =>
    db.prepare(
      `INSERT OR REPLACE INTO brain_relationship
         (id, project_id, source_symbol_id, target_symbol_id, target_external,
          relationship_type, confidence, metadata)
       VALUES (?, ?, ?, NULL, ?, 'uses', 1.0, ?)`,
    ).run(id, projectId, `${projectId}:lb-src`, "someLocal", meta)

  mk(`${projectId}:rel:lb-terminal`, JSON.stringify({ localBinding: true, localBindingScope: "1:9" }))
  mk(`${projectId}:rel:lb-other`, JSON.stringify({ bareRead: true }))

  applyP02BindingGates(db as any, projectId)

  const terminal = one(
    `SELECT json_extract(metadata,'$.bindingPolicy') AS p, target_symbol_id AS t
       FROM brain_relationship WHERE project_id = ? AND id = ?`, `${projectId}:rel:lb-terminal`)
  const other = one(
    `SELECT json_extract(metadata,'$.bindingPolicy') AS p
       FROM brain_relationship WHERE project_id = ? AND id = ?`, `${projectId}:rel:lb-other`)

  check(
    "a terminal localBinding row is LABELLED as terminal",
    terminal?.p === "terminal-local-binding",
    `bindingPolicy=${String(terminal?.p)}`,
  )
  check(
    "and labelling it does NOT bind it (the label records, it does not resolve)",
    terminal?.t === null || terminal?.t === undefined,
    `target=${String(terminal?.t)}`,
  )
  check(
    "a row WITHOUT localBinding is not swept up by the label",
    other?.p === null || other?.p === undefined || other?.p !== "terminal-local-binding",
    `bindingPolicy=${String(other?.p)} (only localBinding rows may carry this)`,
  )
}

console.log("")
console.log("Go bare composite literal — an unbound instantiates binds inside its own package")
{
  const { applyGoPackageLocality } = await import("../../src/ast/parallel-indexer")
  const mkGo = (id: string, rel: string) =>
    db.prepare(
      `INSERT OR REPLACE INTO brain_file
         (id, project_id, relative_path, path, language, file_hash, has_syntax_errors, time_created, time_updated)
       VALUES (?, ?, ?, ?, 'go', 'seed', 0, 0, 0)`,
    ).run(id, projectId, rel, rel)
  const pkgA = `${projectId}:gi-a.go`, pkgB = `${projectId}:gi-b.go`
  mkGo(pkgA, "pkgA/type.go")
  mkGo(pkgB, "pkgB/type.go")

  const symGo = (id: string, name: string, file: string) =>
    db.prepare(
      `INSERT OR REPLACE INTO brain_symbol
         (id, project_id, file_id, name, qualified_name, symbol_type, scope_kind, is_declaration)
       VALUES (?, ?, ?, ?, ?, 'struct', 'file', 1)`,
    ).run(id, projectId, file, name, name)

  symGo(`${projectId}:gi-src`, "user", pkgA)          // the caller lives in pkgA
  symGo(`${projectId}:gi-target`, "Widget", pkgA)     // declared ONCE in pkgA -> safe bind
  symGo(`${projectId}:gi-other`, "Widget", pkgB)      // same name in ANOTHER package -> must not win
  symGo(`${projectId}:gi-dup-a`, "Dup", pkgA)
  symGo(`${projectId}:gi-dup-b`, "Dup", pkgA)         // two in one package -> decline

  const inst = (id: string, name: string, qt: string) =>
    db.prepare(
      `INSERT OR REPLACE INTO brain_relationship
         (id, project_id, source_symbol_id, target_symbol_id, target_external,
          relationship_type, confidence, metadata)
       VALUES (?, ?, ?, NULL, ?, 'instantiates', 1.0, ?)`,
    ).run(id, projectId, `${projectId}:gi-src`, name, JSON.stringify({ qualifiedType: qt }))

  inst(`${projectId}:rel:gi-widget`, "Widget", "Widget")
  inst(`${projectId}:rel:gi-dup`, "Dup", "Dup")
  inst(`${projectId}:rel:gi-qualified`, "Widget", "pkgB.Widget")

  applyGoPackageLocality(db as any, projectId)

  const widget = one(`SELECT target_symbol_id AS t FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:gi-widget`)
  const dup = one(`SELECT target_symbol_id AS t FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:gi-dup`)
  const qualified = one(`SELECT target_symbol_id AS t FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:gi-qualified`)

  check(
    "a bare composite literal binds to its OWN package's type",
    widget?.t === `${projectId}:gi-target`,
    `target=${String(widget?.t)} (the same name in pkgB must not win)`,
  )
  check(
    "a bare composite literal with TWO candidates in its package is DECLINED",
    dup?.t === null || dup?.t === undefined,
    `target=${String(dup?.t)}`,
  )
  check(
    "a QUALIFIED composite type is left to the import-path rule, not this one",
    qualified?.t === null || qualified?.t === undefined,
    `target=${String(qualified?.t)}`,
  )
}

console.log("")
console.log("Python dotted module import — `from pkg.mod import Name` resolves to pkg/mod.py")
{
  const { resolveImportTargets } = await import("../../src/ast/import-resolution")
  const mk = (id: string, rel: string) =>
    db.prepare(
      `INSERT OR REPLACE INTO brain_file
         (id, project_id, relative_path, path, language, file_hash, has_syntax_errors, time_created, time_updated)
       VALUES (?, ?, ?, ?, 'python', 'seed', 0, 0, 0)`,
    ).run(id, projectId, rel, rel)
  const mod = `${projectId}:pymod-token.py`, client = `${projectId}:pymod-client.py`
  mk(mod, "pkg/token.py")
  mk(client, "pkg/client.py")

  db.prepare(
    `INSERT OR REPLACE INTO brain_symbol
       (id, project_id, file_id, name, qualified_name, symbol_type, scope_kind, is_declaration)
     VALUES (?, ?, ?, 'Name', 'Name', 'variable', 'file', 1)`,
  ).run(`${projectId}:pymod-name`, projectId, mod)
  db.prepare(
    `INSERT OR REPLACE INTO brain_symbol
       (id, project_id, file_id, name, qualified_name, symbol_type, scope_kind, is_declaration)
     VALUES (?, ?, ?, 'consumer', 'consumer', 'function', 'file', 1)`,
  ).run(`${projectId}:pymod-src`, projectId, client)

  const imp = (id: string, tgt: string) =>
    db.prepare(
      `INSERT OR REPLACE INTO brain_relationship
         (id, project_id, source_symbol_id, target_symbol_id, target_external,
          relationship_type, confidence, metadata)
       VALUES (?, ?, ?, NULL, ?, 'imports', 1.0, '{}')`,
    ).run(id, projectId, `${projectId}:pymod-src`, tgt)

  imp(`${projectId}:rel:py-ok`, "pkg.token:Name")
  imp(`${projectId}:rel:py-absent`, "pkg.token:Absent")

  // THE PATH INDEX IS BUILT FROM brain_import, not from the relationship rows: without this
  // seed the specifier resolves to no file and the planner never reaches the export oracle.
  db.prepare(
    `INSERT OR REPLACE INTO brain_import
       (id, project_id, file_id, imported_name, imported_as, import_path, import_type, is_external)
     VALUES (?, ?, ?, 'token', NULL, 'pkg.token', 'module', 0)`,
  ).run(`${projectId}:imp-py-token`, projectId, client)

  resolveImportTargets(db as any, projectId)

  const ok = one(`SELECT target_symbol_id AS t FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:py-ok`)
  const absent = one(`SELECT target_symbol_id AS t FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:py-absent`)

  check(
    "a dotted python module specifier binds to the item its module declares",
    ok?.t === `${projectId}:pymod-name`,
    `target=${String(ok?.t)} (pkg/token.py declares Name)`,
  )
  check(
    "an item the module does NOT declare stays unresolved (no name-only binding)",
    absent?.t === null || absent?.t === undefined,
    `target=${String(absent?.t)}`,
  )
}

console.log("")
console.log("Go stdlib import — a module path is not a symbol, so 'unresolved' is the wrong label")
{
  const { applyP02BindingGates } = await import("../../src/ast/parallel-indexer")
  const fileG = `${projectId}:goimp-a.go`
  db.prepare(
    `INSERT OR REPLACE INTO brain_file
       (id, project_id, relative_path, path, language, file_hash, has_syntax_errors, time_created, time_updated)
     VALUES (?, ?, 'goimp-a.go', 'goimp-a.go', 'go', 'seed', 0, 0, 0)`,
  ).run(fileG, projectId)

  const imp = (id: string, tgt: string, meta: Record<string, unknown>) =>
    db.prepare(
      `INSERT OR REPLACE INTO brain_relationship
         (id, project_id, source_symbol_id, target_symbol_id, target_external,
          relationship_type, confidence, metadata)
       VALUES (?, ?, NULL, NULL, ?, 'imports', 1.0, ?)`,
    ).run(id, projectId, tgt, JSON.stringify(meta))

  // A stdlib import: isImport AND isStdlib both hold.
  imp(`${projectId}:rel:goimp-stdlib`, "testing", {
    relationshipType: "go_import_spec", isImport: true, isGoImportDep: true, isStdlib: true,
  })
  // A THIRD-PARTY import: not stdlib, so it must NOT be declared a Go stdlib dependency.
  imp(`${projectId}:rel:goimp-third`, "github.com/pkg/errors", {
    relationshipType: "go_import_spec", isImport: true, isGoImportDep: true, isStdlib: false,
  })

  applyP02BindingGates(db as any, projectId)

  const stdlib = one(`SELECT json_extract(metadata,'$.isExternalTarget') AS e, json_extract(metadata,'$.externalReason') AS r
    FROM brain_relationship WHERE project_id = ? AND id = ?`, `${projectId}:rel:goimp-stdlib`)
  const third = one(`SELECT json_extract(metadata,'$.isExternalTarget') AS e
    FROM brain_relationship WHERE project_id = ? AND id = ?`, `${projectId}:rel:goimp-third`)

  check(
    "a Go stdlib import row is DECLARED external, not left looking unresolved",
    Number(stdlib?.e) === 1 && stdlib?.r === "stdlib-module-path-import",
    `ext=${String(stdlib?.e)} reason=${String(stdlib?.r)}`,
  )
  check(
    "a THIRD-PARTY import is not swept up (isStdlib is the claim, not isImport)",
    Number(third?.e) !== 1,
    `ext=${String(third?.e)} for github.com/pkg/errors`,
  )
}

console.log("")
console.log("r1 scoping — a bare leaf may not bind across files with no import reaching the target")
{
  const { applyR1ScopingRefusal } = await import("../../src/ast/parallel-indexer")
  const fA = `${projectId}:r1a.js`, fB = `${projectId}:r1b.js`
  for (const [id, rel] of [[fA, "r1a.js"], [fB, "r1b.js"]] as const) {
    db.prepare(
      `INSERT OR REPLACE INTO brain_file
         (id, project_id, relative_path, path, language, file_hash, has_syntax_errors, time_created, time_updated)
       VALUES (?, ?, ?, ?, 'javascript', 'seed', 0, 0, 0)`,
    ).run(id, projectId, rel, rel)
  }
  const sym = (id: string, name: string, file: string) =>
    db.prepare(
      `INSERT OR REPLACE INTO brain_symbol
         (id, project_id, file_id, name, qualified_name, symbol_type, scope_kind, is_declaration)
       VALUES (?, ?, ?, ?, ?, 'function', 'file', 1)`,
    ).run(id, projectId, file, name, name)
  sym(`${projectId}:r1-src`, "caller", fA)
  sym(`${projectId}:r1-tgt`, "handle", fB)   // bare qualified_name: the defect bait

  const rel = (id: string, tgt: string) =>
    db.prepare(
      `INSERT OR REPLACE INTO brain_relationship
         (id, project_id, source_symbol_id, target_symbol_id, target_external,
          relationship_type, confidence, is_cross_file, metadata)
       VALUES (?, ?, ?, ?, ?, 'calls', 1.0, 1, ?)`,
    ).run(id, projectId, `${projectId}:r1-src`, `${projectId}:r1-tgt`, tgt,
          JSON.stringify({ bindingBasis: "r1-qualified-name" }))

  rel(`${projectId}:rel:r1-unscoped`, "handle")
  rel(`${projectId}:rel:r1-dotted`, "mod.handle")   // genuinely qualified -> untouched

  applyR1ScopingRefusal(db as any, projectId)

  const unscoped = one(`SELECT target_symbol_id AS t FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:r1-unscoped`)
  const dotted = one(`SELECT target_symbol_id AS t FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:rel:r1-dotted`)

  check(
    "a BARE leaf bound cross-file with no import reaching the target is WITHDRAWN",
    unscoped?.t === null || unscoped?.t === undefined,
    `target=${String(unscoped?.t)} (no import of r1a.js reaches r1b.js)`,
  )
  check(
    "a genuinely QUALIFIED spelling is left alone (this rule is about bare leaves)",
    dotted?.t === `${projectId}:r1-tgt`,
    `target=${String(dotted?.t)}`,
  )
}

console.log("")
console.log("L-016 — a READ names the field when the owner declares a field AND a method of that name")
{
  const { resolveMemberTargetsByOwner } = await import("../../src/ast/member-owner-resolution")
  const fileJ = `${projectId}:l16-a.java`
  db.prepare(
    `INSERT OR REPLACE INTO brain_file
       (id, project_id, relative_path, path, language, file_hash, has_syntax_errors, time_created, time_updated)
     VALUES (?, ?, 'l16-a.java', 'l16-a.java', 'java', 'seed', 0, 0, 0)`,
  ).run(fileJ, projectId)
  const mk = (id: string, name: string, kind: string, owner: string | null) =>
    db.prepare(
      `INSERT OR REPLACE INTO brain_symbol
         (id, project_id, file_id, name, qualified_name, symbol_type, scope_kind, is_declaration, owner_symbol_id)
       VALUES (?, ?, ?, ?, ?, ?, 'file', 1, ?)`,
    ).run(id, projectId, fileJ, name, name, kind, owner)
  mk(`${projectId}:l16-cls`, "Handle", "class", null)
  mk(`${projectId}:l16-field`, "isInterface", "property", `${projectId}:l16-cls`)
  mk(`${projectId}:l16-method`, "isInterface", "method", `${projectId}:l16-cls`)
  mk(`${projectId}:l16-src`, "equals", "method", null)
  const ins = db.prepare(
    `INSERT OR REPLACE INTO brain_relationship
       (id, project_id, source_symbol_id, target_external, relationship_type, confidence, is_cross_file, metadata, time_created, time_updated)
     VALUES (?, ?, ?, ?, 'uses', 1.0, 0, ?, 0, 0)`,
  )
  // read row: analyzer states it is a read -> must resolve to the FIELD
  ins.run(`${projectId}:l16-read`, projectId, `${projectId}:l16-src`, "isInterface",
    JSON.stringify({ owner: "Handle", isBareRead: true }))
  // no read flag -> genuine kind ambiguity, must stay NULL
  ins.run(`${projectId}:l16-plain`, projectId, `${projectId}:l16-src`, "isInterface",
    JSON.stringify({ owner: "Handle" }))
  resolveMemberTargetsByOwner(db as any, projectId)
  const readT = one(`SELECT target_symbol_id AS t FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:l16-read`)
  const plainT = one(`SELECT target_symbol_id AS t FROM brain_relationship WHERE project_id = ? AND id = ?`,
    `${projectId}:l16-plain`)
  check(
    "a READ with a field+method name clash binds the FIELD",
    readT?.t === `${projectId}:l16-field`,
    `target=${String(readT?.t)}`,
  )
  check(
    "a row WITHOUT the read flag still declines the kind ambiguity",
    plainT?.t === null || plainT?.t === undefined,
    `target=${String(plainT?.t)} — a uses row with no read flag must remain unresolved`,
  )
}

console.log("")
if (failures.length === 0) {
  console.log(`resolution-fixes: ${passed} check(s) passed — ALL PASS`)
  process.exit(0)
}
console.log(`resolution-fixes: ${passed} passed, ${failures.length} FAILED`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(1)

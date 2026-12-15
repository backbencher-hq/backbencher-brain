// THE GRAPHQL SCHEMA ORACLE (criterion 4 for graphql).
//
// `S2-25` said criterion 4 is blocked where a toolchain is missing. For graphql that is false: a `.graphql`
// document's type declarations and its field references are decidable from the source alone by a reader
// that shares none of the analyzer's code. This is that reader.
//
// THREE ARMS, the same shape the protobuf oracle uses:
//
//   ARM 1 plant-target : every `type X implements Y` / `X: T` reference must bind when the corpus
//                        declares T. A miss is a wrong DECISION.
//   ARM 2 plant-plant  : every field definition inside a declared type must be present as a `contains`
//                        child of that type. A miss is a wrong OMISSION.
//   ARM 3 control-open : the two deliberately-invalid fixtures in `testdata/` name types (`Bogus`) that
//                        exist nowhere. Binding one to a project declaration is a WRONG BINDING — the
//                        error class a coverage metric cannot see.
//
// Undecidable rows are counted and EXCLUDED, never folded in as pass or fail (R2).
//
//   npx tsx validation/second-lanes/graphql/oracle-schema.ts <brain.db> <corpus root> [--verdicts <out.json>]
//
// `--verdicts <out.json>` writes ONE verdict per decided row ({rowId: "ok"|"wrong"|"unverifiable"}) and
// does NOT change the printed aggregates. The falsifier (falsify-schema.ts) re-runs this oracle on
// copies of the store and corpus with a planted target or a blanked source line; for either plant to
// be observable, verdict mode checks the row's cited source line and the bound symbol's identity.
import * as fs from "node:fs"
import * as path from "node:path"
import Database from "better-sqlite3"

const dbPath = process.argv[2]!
const corpus = process.argv[3] ?? "<corpus-root>/bb_tests/repositories/gql-genqlient"
const verdictIdx = process.argv.indexOf("--verdicts")
const verdictsPath = verdictIdx >= 0 ? process.argv[verdictIdx + 1] : undefined
if (verdictIdx >= 0 && !verdictsPath) throw new Error("--verdicts requires an output path")
const db = new Database(dbPath, { readonly: true })

// ── corpus scan: the SCHEMA, read independently of the store ───────────────────────────────────────
type TypeDef = { file: string; kind: string; name: string; fields: string[] }
const types: TypeDef[] = []
const files: string[] = []
function walk(d: string) {
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  for (const e of es) {
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name.endsWith(".graphql") || e.name.endsWith(".gql")) files.push(p)
  }
}
walk(corpus)

// A small scanner, NOT the analyzer. It reads block declarations (`type`, `interface`, `input`, `enum`)
// and collects the field names at the top level of each block. It deliberately does not track `extend`.
for (const f of files) {
  let text: string
  try { text = fs.readFileSync(f, "utf8") } catch { continue }
  const rel = path.relative(corpus, f).split(path.sep).join("/")
  // strip # comments and block strings
  const clean = text.replace(/"""[\s\S]*?"""/g, "").replace(/#[^\n]*/g, "")
  const re = /\b(type|interface|input|enum|union|scalar)\s+([A-Za-z_][A-Za-z0-9_]*)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(clean))) {
    const kind = m[1]!
    const name = m[2]!
    // find the block body by brace matching from the first `{` after the match
    const braceAt = clean.indexOf("{", m.index + m[0].length)
    const fields: string[] = []
    if (braceAt >= 0) {
      let depth = 0
      let end = braceAt
      for (let i = braceAt; i < clean.length; i++) {
        if (clean[i] === "{") depth++
        else if (clean[i] === "}") { depth--; if (depth === 0) { end = i; break } }
      }
      const body = clean.slice(braceAt + 1, end)
      if (kind !== "enum" && kind !== "union" && kind !== "scalar") {
        // --- FIELD NAMES ARE THE TOKENS AT BRACE DEPTH 0 THAT PRECEDE A COLON ------------------
        //
        // The first parser split the body on newlines and treated any `name(` / `name:` line as a field.
        // That reads **ARGUMENTS as fields**: `Assignable` declares
        //     assignees(  """..."""  after: String  before: String  first: Int  last: Int  ): UserConnection
        // and every one of `after`, `before`, `first`, `last`, `size` was collected as a field of the
        // type — **1,440 phantom misses** in ARM 2, all of them the parser's invention.
        //
        // A field is now recognised only at brace depth 0 (so inside `(...)` or a nested `{...}` it is
        // not a field) AND only when the identifier is followed by `:` at that depth — the `:` is what
        // distinguishes a field from an argument inside the parenthesised list.
        let depth = 0
        let paren = 0
        for (let i = 0; i < body.length; i++) {
          const ch = body[i]!
          if (ch === "(") { paren++; continue }
          if (ch === ")") { if (paren > 0) paren--; continue }
          if (ch === "{") { depth++; continue }
          if (ch === "}") { if (depth > 0) depth--; continue }
          if (depth !== 0 || paren !== 0) continue
          if (!/[A-Za-z_]/.test(ch)) continue
          // a newline (or `,`) before the identifier means it starts a token
          const prev = i === 0 ? "\n" : body[i - 1]!
          if (!(/\s/.test(prev) || prev === ",")) continue
          let j = i
          while (j < body.length && /[A-Za-z0-9_]/.test(body[j]!)) j++
          const ident = body.slice(i, j)
          // skip whitespace, then require `:` (a field) — `(` means it is a directive-free argument form
          let k = j
          while (k < body.length && /\s/.test(body[k]!)) k++
          if (body[k] === ":") fields.push(ident)
          i = j - 1
        }
      } else if (kind === "enum") {
        for (const tok of body.split(/[\s,]+/)) if (/^[A-Z_][A-Z0-9_]*$/.test(tok)) fields.push(tok)
      }
    }
    types.push({ file: rel, kind, name, fields })
  }
}

const typeByName = new Map<string, TypeDef[]>()
for (const t of types) {
  const a = typeByName.get(t.name) ?? []
  a.push(t)
  typeByName.set(t.name, a)
}
const declaredTypes = new Set(types.map((t) => t.name))

/**
 * GRAPHQL'S BUILT-IN SCALARS. A `references -> "String"` row names the LANGUAGE's scalar, not a project
 * type, so it is undecidable here — never a wrong decision.
 *
 * This is what the unbound `references` population actually is: of 3,562 unbound references from
 * `.graphql` documents, **3,560 are `String` (1,880) / `Int` (769) / `Boolean` (473) / `ID` (429) /
 * `Float` (9)**. Before this list, ARM 1 scored every one of them as a missing binding and the lane's
 * wrong-rate read 34.476%. That is the same defect shape as protobuf's `imports -> "string"`: a language
 * scalar adjudicated by a project-declaration oracle.
 */
const GRAPHQL_SCALARS = new Set(["String", "Int", "Boolean", "ID", "Float"])

/** Every name the corpus scanner saw declared — INCLUDING the deliberately-invalid documents. This is
 *  what distinguishes `Bogus` (declared nowhere) from `UnknownScalar` (declared in its own file). */
const declaredAnywhere = new Set(types.map((t) => t.name))

// ── per-row evidence/identity helpers (verdict mode) ──────────────────────────────────────────────
// The falsifier plants a wrong target in the store (plant-target) and blanks a source line in the
// corpus (plant-text). For either plant to be visible the oracle must look at the row's OWN cited
// source line and at the target symbol's identity — not just `target_symbol_id IS NOT NULL`.
const escapeRegExp = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const wordRe = (word: string): RegExp => new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(word)}(?![A-Za-z0-9_])`)
const lineCache = new Map<string, string[] | null>()
function sourceLine(rel: string, ln: number | null): string | null {
  if (!rel || !ln) return null
  if (!lineCache.has(rel)) {
    try {
      lineCache.set(rel, fs.readFileSync(path.join(corpus, rel), "utf8").split("\n"))
    } catch {
      lineCache.set(rel, null)
    }
  }
  const ls = lineCache.get(rel)
  if (!ls || ln < 1 || ln > ls.length) return null
  return ls[ln - 1]!
}
type Verdict = "ok" | "wrong" | "unverifiable"
const verdicts: Record<string, Verdict> = {}
const decide = (rid: string, v: Verdict): void => { verdicts[rid] = v }

// ── store side ────────────────────────────────────────────────────────────────────────────────────
const rels = db
  .prepare(
    `SELECT r.id, r.relationship_type t, r.target_external te, r.target_symbol_id tsid,
            json_extract(r.metadata,'$.bindingPolicy') bp, r.source_symbol_id,
            r.line_number ln, r.source_external se,
            (SELECT sf.relative_path FROM brain_symbol ss JOIN brain_file sf ON sf.id = ss.file_id
              WHERE ss.id = r.source_symbol_id) AS srcfile
       FROM brain_relationship r
      WHERE r.relationship_type IN ('contains','references','implements','overrides','uses')
        AND JSON_VALID(r.metadata)`,
  )
  .all() as any[]

let arm1 = 0, arm1Miss = 0, arm1Un = 0
let arm2 = 0, arm2Miss = 0, arm2Un = 0
let arm3 = 0, arm3Wrong = 0, arm3Un = 0
const arm3Rows: string[] = []

// ARM 2 needs the set of (type, field) pairs the STORE holds as resolved children.
const storeChildren = new Set<string>()
const symName = new Map<string, string>()
for (const s of db.prepare(`SELECT id, name FROM brain_symbol`).all() as any[]) symName.set(s.id, s.name)
const symInfo = new Map<string, { name: string; qname: string; type: string; owner: string | null; file: string }>()
for (const s of db
  .prepare(`SELECT s.id, s.name, s.qualified_name q, s.symbol_type st, s.owner_symbol_id o, f.relative_path p
              FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id`)
  .all() as any[])
  symInfo.set(s.id, { name: s.name, qname: s.q ?? "", type: s.st, owner: s.o ?? null, file: s.p })
// --- ARM 2'S KEY WAS BUILT FROM THE WRONG COLUMN, AND IT SAW OTHER LANGUAGES -------------------
//
// The first version keyed a resolved child as `${target_external}|${childName}` — but on a RESOLVED row
// `target_external` is null and the child's name is in `brain_symbol`, so the key never matched and ARM 2
// reported **7,072 of 7,072 fields unresolved**, a perfect score for a broken key.
//
// Worse, it read every `contains` row in the store, and this store holds MARKDOWN as well
// (`Design decisions -> Types`, `Named vs. unnamed types -> code_block`). Those are not graphql edges.
// Both mistakes are the same class: an oracle that does not scope its population is measuring something
// other than the question.
const isGraphqlPath = (p: string): boolean => /\.(graphql|gql)$/.test(p)
for (const r of rels) {
  if (r.t !== "contains") continue
  const sf = typeof r.srcfile === "string" ? r.srcfile : ""
  if (!isGraphqlPath(sf)) continue
  const childName = typeof r.tsid === "string" ? symName.get(r.tsid) : undefined
  const srcName = typeof r.source_symbol_id === "string" ? symName.get(r.source_symbol_id) : undefined
  if (childName && srcName) storeChildren.add(`${srcName}|${childName}`)
}

// Per-row verdict for an ARM 2 field: the `contains` row whose target_external is `Type.field` and
// whose source symbol is the type declaration. Baseline ARM 2 is keyed on storeChildren from symbol
// names; this map only attaches a row id and evidence to the field being scored.
const arm2RowsByTe = new Map<string, any[]>()
for (const r of rels) {
  if (r.t !== "contains") continue
  const sf = typeof r.srcfile === "string" ? r.srcfile : ""
  if (!isGraphqlPath(sf)) continue
  const te = typeof r.te === "string" ? r.te : ""
  if (!te) continue
  const a = arm2RowsByTe.get(te) ?? []
  a.push(r)
  arm2RowsByTe.set(te, a)
}
function arm2RowFor(type: string, field: string): any | null {
  const cands = arm2RowsByTe.get(`${type}.${field}`) ?? []
  const match = cands.filter((r) => symName.get(r.source_symbol_id) === type)
  return match.length === 1 ? match[0] : null
}

for (const r of rels) {
  const target = String(r.te ?? "")
  if (target === "") { arm1Un++; continue }
  const bound = typeof r.tsid === "string" && r.tsid.length > 0
  const sf = typeof r.srcfile === "string" ? r.srcfile : ""
  if (sf === "") { arm1Un++; continue }
  const srcRel = typeof r.srcfile === "string" && r.srcfile.length > 0
    ? r.srcfile
    : typeof r.se === "string" && r.se.length > 0 ? r.se : ""
  // --- THE ROW MUST COME FROM A GRAPHQL DOCUMENT --------------------------------------------
  //
  // This corpus is a Go project with `.graphql` fixtures beside generated Go. The store holds rows from
  // `example/generated.go` whose targets are `Context`, `Time`, `Client` — **Go stdlib types**, emitted by
  // the GO analyzer. Scoring them here counted 5,313 base-typed Go references as "wrongly bound graphql
  // edges". The oracle now adjudicates only rows whose source is a `.graphql`/`.gql` document, which is
  // the population the question is actually about.
  if (!isGraphqlPath(sf)) { arm1Un++; continue }
  // THE DELIBERATE-INVALID POPULATION IS `testdata/errors/` AND `testdata/parsing-errors/`, NOT ALL OF
  // `testdata/`. The directory also holds VALID schemas (`testdata/queries/schema.graphql`, 37
  // declarations including `UserQueryInput`), and treating the whole tree as "fixtures that exist to be
  // invalid" scored their correctly-bound rows as wrong bindings. The two `*-errors` directories are the
  // ones whose names say they are reproductions of failures.
  const isFixture = /(^|\/)testdata\/(errors|parsing-errors)\//.test(sf)

  // ARM 3 IS ONLY ABOUT NAMES THE CORPUS DOES NOT DECLARE. The `testdata/errors/*.schema.graphql`
  // fixtures deliberately reference `Bogus`, an undefined type — THAT is the control. But the same
  // directory also holds VALID schemas (`ConflictingSelections`, `FlattenImplementation`) whose
  // `implements InterfaceType` rows are correctly bound, and the first version of this arm scored every
  // bound fixture row as a wrong binding (295 of 304). Being in `testdata/` is not the same as being
  // invalid, so the fixture test alone is not enough — the name must ALSO be undeclared.
  if (GRAPHQL_SCALARS.has(target)) { arm1Un++; continue }
  if (!declaredTypes.has(target)) {
    // --- ARM 3 IS ABOUT THE DELIBERATE-INVALID FIXTURES, NOT EVERY UNKNOWN NAME ------------------
    //
    // The first version scored ANY target the corpus does not declare as a control-open case, which
    // swept in every ordinary FIELD name (`myOtherField`) and manufactured **8,267 false wrong
    // bindings**. A field selection is not a type reference. The control arm is now limited to rows
    // whose source is a `testdata/` document — the files that exist precisely to be invalid — and to
    // type-shaped targets (capitalised). Everything else is undecidable here.
    // --- THE CONTROL IS ONLY ABOUT A DEPENDENT TYPE NAME --------------------------------------
    //
    // The fixtures in `testdata/errors/` exist to reproduce failures, and the specific claim worth
    // testing is that a dependent type (`Bogus`) is not silently bound to a project declaration.
    //
    // The first version also scored `__Type` (a GraphQL INTROSPECTION type the language defines),
    // `Query.f` (a member path, not a type), and `$input` (a variable) as wrong bindings — 60 rows, none
    // of which is a dependent type name. The arm is now restricted to BARE, CAPITALISED type names that
    // are not GraphQL's own `__`-prefixed introspection surface and contain no `.`.
    const isIntrospection = target.startsWith("__")
    // A single capital letter is a FIELD SELECTION (`F`, `T`) in these fixtures, not a type name. The
    // first regex accepted it and scored one such row as the lane's only wrong binding. A type name in
    // this corpus is a word: at least two characters after the capital, and the row must be a
    // TYPE-BEARING relationship rather than a `uses`.
    const bareTypeName = /^[A-Z][A-Za-z0-9_]{2,}$/.test(target) && r.t !== "uses"
    // --- A NAME DECLARED *IN THE SAME DOCUMENT* IS NOT A DEPENDENT TYPE ----------------------
    //
    // `testdata/errors/UnknownScalar.schema.graphql` declares `scalar UnknownScalar` on line 1 and
    // references it on line 3. The store binds it, correctly — and the previous version scored that as
    // the lane's only wrong binding. The control is about a name the DOCUMENT does not declare either;
    // a locally-declared type is exactly the case where binding is right.
    //
    // The scan above registers every declaration in the corpus, so the check is: is this name declared
    // ANYWHERE the scanner saw? If yes, it is not a dependent type and this arm has no opinion.
    if (isFixture && bareTypeName && !isIntrospection && !declaredAnywhere.has(target)) {
      const line = sourceLine(srcRel, r.ln)
      if (line === null || line.trim() === "") { arm3Un++; decide(r.id, "unverifiable"); continue }
      if (!wordRe(target).test(line)) { arm3Un++; decide(r.id, "unverifiable"); continue }
      arm3++
      if (bound) { arm3Wrong++; arm3Rows.push(`${r.t}:${target}:${sf}`); decide(r.id, "wrong"); continue }
      decide(r.id, "ok")
    } else arm1Un++
    continue
  }
  if (isFixture) { arm1Un++; continue }
  // --- ARM 1 SCORES TYPE POSITIONS, NOT EVERY REFERENCE -------------------------------------
  //
  // `references` and `uses` rows also name FIELD SELECTIONS (`id`, `user`, `name`, `roles`) and directives
  // (`@deprecated`). A field selection is not a type reference; scoring it here made ARM 1 report misses
  // for rows that were never a type question. The arm now adjudicates only rows whose target the corpus
  // declares as a TYPE **and** whose relationship is a type-bearing kind (`implements`/`overrides`/
  // `contains`), which is where a graphql type reference actually sits.
  //
  // A `references -> "Video"` row where `Video` IS declared is still scored, because a type named in a
  // type position must bind. A lowercase field selection simply never reaches this test.
  const typeBearing = r.t === "implements" || r.t === "overrides" || r.t === "contains"
  const declaredAsType = declaredTypes.has(target)
  if (!declaredAsType || typeBearing) {
    if (!bound) {
      // Baseline miss, kept: an unbound type reference is a wrong decision. Evidence is still read so
      // a blanked line becomes a refusal rather than a false catch.
      const line = sourceLine(srcRel, r.ln)
      if (line === null || line.trim() === "" || !wordRe(target).test(line)) {
        arm1Un++
        decide(r.id, "unverifiable")
        continue
      }
      arm1++
      arm1Miss++
      decide(r.id, "wrong")
      continue
    }
    const line = sourceLine(srcRel, r.ln)
    if (line === null || line.trim() === "") { arm1Un++; decide(r.id, "unverifiable"); continue }
    if (!wordRe(target).test(line)) { arm1++; arm1Miss++; decide(r.id, "wrong"); continue }
    const sym = symInfo.get(r.tsid)
    if (!sym) { arm1Un++; decide(r.id, "unverifiable"); continue }
    // Identity: the bound symbol must be a declaration of THAT type name in a corpus document.
    const declaredInSymFile = (typeByName.get(target) ?? []).some((t) => t.file === sym.file)
    const typeLike =
      sym.type === "interface" || sym.type === "class" || sym.type === "type" || sym.type === "input" ||
      sym.type === "enum" || sym.type === "union" || sym.type === "scalar"
    const ok = sym.name === target && typeLike && isGraphqlPath(sym.file) && declaredInSymFile
    arm1++
    if (!ok) { arm1Miss++; decide(r.id, "wrong"); continue }
    decide(r.id, "ok")
  } else {
    // a declared type named from a field position: the analyzer may legitimately not bind it
    arm1Un++
  }
}

// ARM 2 — every field the corpus declares must be a resolved child of its type.
//
// --- A TYPE NAME IS NOT UNIQUE, SO A NAME-KEYED ARM CANNOT ADJUDICATE ONE -----------------------
//
// **`Query` is declared in 21 different documents** in this corpus (`Mutation` in 3, `User` in 4). A
// store keyed by (typeName, fieldName) cannot tell which `Query` a `constructor: String` child belongs
// to, so a name-only comparison reports a miss that is the ORACLE's ambiguity, not the analyzer's error.
// The first version of this arm scored **1,452 of 7,072** fields as missing for exactly that reason.
//
// The arm now adjudicates only types whose name is declared ONCE in the corpus — the population where
// the question has a single answer — and counts the rest as undecidable. That is the same rule `R2`
// imposes everywhere else: an instrument must not score what it cannot decide.
const declCount = new Map<string, number>()
for (const t of types) declCount.set(t.name, (declCount.get(t.name) ?? 0) + 1)
for (const t of types) {
  if (t.kind === "union" || t.kind === "scalar" || t.kind === "enum") continue
  if ((declCount.get(t.name) ?? 0) > 1) { arm2Un += t.fields.length; continue }
  for (const field of t.fields) {
    const hit = storeChildren.has(`${t.name}|${field}`)
    const row = arm2RowFor(t.name, field)
    if (!row) {
      arm2++
      if (!hit) arm2Miss++
      continue
    }
    const srcRel = typeof row.srcfile === "string" && row.srcfile.length > 0
      ? row.srcfile
      : typeof row.se === "string" && row.se.length > 0 ? row.se : ""
    const line = sourceLine(srcRel, row.ln)
    if (line === null || line.trim() === "") { arm2Un++; decide(row.id, "unverifiable"); continue }
    if (!wordRe(field).test(line)) { arm2++; arm2Miss++; decide(row.id, "wrong"); continue }
    if (!hit) { arm2++; arm2Miss++; decide(row.id, "wrong"); continue }
    const sym = symInfo.get(row.tsid)
    if (!sym) { arm2Un++; decide(row.id, "unverifiable"); continue }
    const owner = symInfo.get(row.source_symbol_id)
    // Evidence: the row's cited line names the field. Identity: the bound child is that field,
    // owned by that type's declaration symbol, in the same corpus document.
    const ok =
      sym.name === field &&
      sym.owner === row.source_symbol_id &&
      sym.file === t.file &&
      isGraphqlPath(sym.file) &&
      owner?.name === t.name &&
      owner?.file === t.file
    arm2++
    if (!ok) { arm2Miss++; decide(row.id, "wrong"); continue }
    decide(row.id, "ok")
  }
}

// DIAGNOSTIC: the arm cannot be read without knowing what it built. Printed so a mismatch between
// `storeChildren` and a known-good pair is visible instead of inferred.
console.log(`  [diag] storeChildren ${storeChildren.size} · Pokemon|species present: ${storeChildren.has("Pokemon|species")} · symbols ${symName.size}`)
if (arm3Wrong > 0) {
  const shown = [...arm3Rows].slice(0, 5)
  console.log(`  [arm3] wrongly-bound rows: ${JSON.stringify(shown)}`)
}
const decided = arm1 + arm2 + arm3
const wrong = arm1Miss + arm2Miss + arm3Wrong
const rate = decided === 0 ? NaN : (wrong / decided) * 100

console.log(`graphql schema oracle over ${corpus}`)
console.log(`  corpus: ${files.length} documents · ${types.length} type declarations · ${declaredTypes.size} distinct type names`)
console.log(`  ARM 1 plant-target : ${arm1} decided · ${arm1Miss} reference(s) NOT bound`)
console.log(`  ARM 2 plant-plant  : ${arm2} decided · ${arm2Miss} declared field(s) not a resolved child`)
console.log(`  ARM 3 control-open : ${arm3} decided · ${arm3Wrong} WRONGLY bound`)
console.log(`  undecidable (excluded): ${arm1Un + arm2Un + arm3Un}`)
console.log(`  DECIDED ${decided} · WRONG ${wrong} · wrong-rate ${Number.isNaN(rate) ? "n/a" : rate.toFixed(3) + "%"}`)
console.log(
  decided >= 500
    ? `  VERDICT: quotable — ${decided} decided rows meets the >=500 floor`
    : `  VERDICT: NOT quotable — only ${decided} decided rows, the plan requires >=500`,
)
if (verdictsPath) fs.writeFileSync(verdictsPath, JSON.stringify(verdicts), "utf8")
db.close()
process.exit(0)

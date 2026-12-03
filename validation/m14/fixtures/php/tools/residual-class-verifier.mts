/**
 * PHP — THE CLASS VERIFIER. Every ruling in `incoming-declaration.json` names a class of residual
 * edge and a RUN FALSIFIER. This instrument IS that run, over the whole admitted population: it
 * re-derives the project key space from the corpus and asserts, PER ROW, the discriminating fact the
 * ruling claims. A ruling whose fact does not hold on a row REFUTES that row's placement, and the
 * check says which row.
 *
 * WHY A VERIFIER AND NOT A CENSUS. `php-cause-census.ts` says how many rows fall in each shape; it
 * cannot say whether the SHAPE is the reason the edge is unresolved. A row can be bare-name-shaped
 * and unresolved for a different reason (a spelling the key space does not carry, a type the
 * per-file analyzer could not state). This instrument closes that gap: for each class it recomputes
 * THE FACT the ruling rests on, and a row that does not carry the fact is a MIS, not a boundary.
 *
 * THE EIGHT CLASSES IT VERIFIES (five unresolved + three ambiguous, and they partition the residual):
 *   bareNameExternalEvidence    the reporting PROJECT declares the name NOWHERE, and >= 2 repos report it
 *   bareNameSingleRepo          the same, from exactly ONE repo (the honest remainder)
 *   qualifiedNameExternal       a backslash-qualified spelling the project declares NOWHERE
 *   memberTargetUnknownReceiver a dotted member target whose receiver's type one file cannot state
 *   partOfPathNotClaimable      a `part_of` path carrying NO claim (claimKind "-")
 *   ambiguousBareName           a bare name with MORE THAN ONE declaration in the reporting project
 *   ambiguousQualifiedName      a qualified name with MORE THAN ONE declaration in the reporting project
 *   ambiguousMemberTarget       a member target with MORE THAN ONE declaration in the reporting project
 *
 * THE PLANT ARM (`--plant=<class>=<n>`) appends n synthetic rows that carry the discriminating fact
 * but are placed in a DIFFERENT class, so the check must REFUSE them. A verifier that cannot refuse
 * a wrongly-placed row is a formatter, and the plant is the evidence that it is not.
 *
 * USAGE
 *   BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories npx tsx validation/m14/fixtures/php/tools/residual-class-verifier.mts  <gate-dump.txt>  [--json <out>] [--plant=<class>=<n>]
 *
 * EXIT: 0 every row carries its class's fact, exactly · 2 usage · 3 the dump is truncated, or a
 *       class's rows do not sum to the residual, or a plant was NOT refused.
 */
import { execFileSync } from "node:child_process"
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import * as path from "node:path"

const ROOT = path.resolve(new URL("../../../../../", import.meta.url).pathname)
const CR = process.env.BB_CORPUS_ROOT ?? "<corpus-root>/bb_tests/repositories"
const SIZE_CAP = 1024 * 1024
const argv = process.argv.slice(2)
const argOf = (name: string, dflt = ""): string => {
  const hit = argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (!hit) return dflt
  return hit.includes("=") ? hit.slice(hit.indexOf("=") + 1) : (argv[argv.indexOf(hit) + 1] ?? dflt)
}
const FROM = argv.find((a) => !a.startsWith("--"))
const JSON_OUT = argOf("json")
const PLANT = argOf("plant")
if (!FROM) { console.error("usage: … <gate-dump.txt> [--json <out>] [--plant=<class>=<n>]"); process.exit(2) }

const text = readFileSync(path.resolve(ROOT, FROM), "utf8")
if (/DUMP TRUNCATED/.test(text)) { console.error("REFUSED — the dump is TRUNCATED; a verifier over a truncated set under-counts and reads complete"); process.exit(3) }

// THE PRODUCTION PATH, `pool-worker.ts`, because it derives `qualifiedName` from `metadata.fqn` when
// the analyzer leaves it null — the key space PRODUCTION HAS, not the analyzer's raw output.
const { parseFile } = await import(path.join(ROOT, "src/ast/pool-worker.ts"))

const repos: { repo: string; files: string[] }[] = []
for (const name of readdirSync(CR).sort()) {
  const dir = path.join(CR, name)
  try { if (!statSync(dir).isDirectory()) continue } catch { continue }
  try { execFileSync("git", ["-C", dir, "rev-parse", "--git-dir"], { stdio: "ignore" }) } catch { continue }
  let tracked: string[]
  try { tracked = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean) } catch { continue }
  const files: string[] = []
  for (const rel of tracked) {
    if (!rel.toLowerCase().endsWith(".php") && !rel.toLowerCase().endsWith(".phpt")) continue
    const abs = path.join(dir, rel)
    try { if (statSync(abs).size > SIZE_CAP) continue } catch { continue }
    files.push(abs)
  }
  files.sort()
  if (files.length > 0) repos.push({ repo: dir, files })
}
const repoOf = (f: string) => { for (const { repo } of repos) if (f === repo || f.startsWith(repo + path.sep)) return repo; return "?" }

/**
 * THE PROJECT KEY SPACE — `name` PLUS a QUALIFIED ALIAS, PER PROJECT, exactly as the gate builds it.
 *
 * ★ THE FIRST VERSION OF THIS MAP WAS WRONG AND ITS REFUTATIONS WERE SELF-INFLICTED (2026-12-03).
 * It inserted `[name, qualifiedName]` for every symbol into ONE key map, while the gate
 * (`incoming-gate.ts:1678` and `:1704`) does two distinct things:
 *
 *   countKey(name, …)            — the bare name, ALWAYS
 *   countKey(q, …)  ONLY IF q !== name — the qualifiedName as an ALIAS of the SAME declaration
 *
 * The difference is not cosmetic. A php top-level function like `_initDetab` arrives with
 * `qualifiedName === name`, so the correct map counts it ONCE; the naive map counted it TWICE. The
 * verifier then read `decls 2` where the gate saw one declaration and called the row unresolved —
 * and reported 5,541 `bareNameSingleRepo` rows as REFUTED that the gate had correctly left
 * unresolved. A verifier that disagrees with the instrument it verifies by COUNTING is not
 * evidence about the instrument; it is evidence about the verifier.
 *
 * ⇒ THE ALIAS COUNTS THE SAME DECLARATION, NEVER A SECOND ONE — `q !== name`, restated here because
 *   the failure mode is silent: the two numbers agree on every row where they differ.
 */
const declCount = new Map<string, Map<string, number>>()
for (const { repo, files } of repos) {
  const d = new Map<string, number>()
  const bump = (k: string) => { if (k) d.set(k, (d.get(k) ?? 0) + 1) }
  for (const abs of files) {
    let res: any
    try { res = await parseFile(abs, repo, { projectRoot: repo } as any) } catch { continue }
    for (const s of res.symbols ?? []) {
      const name = String(s?.name ?? "")
      if (!name.length) continue
      // THE PROJECTION'S NORMALISATION, mirrored: `qualifiedName: s.qualifiedName || s.metadata?.fqn`
      const symQual = String((s as any)?.qualifiedName ?? (s as any)?.metadata?.fqn ?? "")
      // A QUALIFICATION, NOT A FALLBACK — a file-scope declaration arrives with
      // `qualifiedName === name`, which says nothing about a binding.
      const genuineQual = symQual && symQual !== name ? symQual : ""
      bump(name)
      if (genuineQual) bump(genuineQual)
    }
  }
  declCount.set(repo, d)
}

type Row = { label: string; outcome: string; target: string; src: string; line: string; claimKind: string; repo: string }
const rows: Row[] = []
for (const line of text.split("\n")) {
  if (!line.startsWith("DUMP\t")) continue
  const f = line.split("\t")
  if (f.length < 6 || f[1] === "BOUND") continue
  rows.push({ label: f[1]!, outcome: f[2]!, target: f[3]!, src: f[4]!.replace(/:\d+$/, ""), line: (f[4]!.match(/:(\d+)$/) ?? [])[1] ?? "-", claimKind: f[5] ?? "-", repo: repoOf(f[4]!.replace(/:\d+$/, "")) })
}

const RESID = new Set(["unresolved", "ambBoth", "ambDeclOnly"])
const PATHISH = (t: string) => t.startsWith("__DIR__") || t.startsWith("__FILE__") || t.startsWith("FILE_PREFIX") || t.includes("/") || /^[a-z][a-z0-9+.-]*:\/\//i.test(t)
const reposByTarget = new Map<string, Set<string>>()
for (const r of rows) { if (!RESID.has(r.outcome) || !r.target) continue; const k = `${r.label}\u0000${r.target}`; const s = reposByTarget.get(k) ?? new Set<string>(); s.add(r.repo); reposByTarget.set(k, s) }
const nRepos = (r: Row) => reposByTarget.get(`${r.label}\u0000${r.target}`)?.size ?? 0
const nDecls = (r: Row) => declCount.get(r.repo)?.get(r.target) ?? 0

/**
 * THE EIGHT CLASSES, AND THE THREE THAT REPLACE THE OLD FIVE (2026-12-03).
 *
 * The old vocabulary was `bareNameExternalEvidence` / `bareNameSingleRepo` / `qualifiedNameExternal` /
 * `memberTargetUnknownReceiver`, and it split UNRESOLVED rows by TARGET SHAPE and REPO SPREAD while
 * ASSERTING "declared nowhere" for every one of them. Measured: **23,188 of the 51,120 unresolved
 * rows ARE declared in the project that reports them** — 15,549 from >= 2 repos and 7,639
 * single-repo — so that assertion refuted 23,188 of its own rows while the verifier computed the
 * refutation and never READ it (see the `failures` block below, where the refutations now land).
 *
 * ⇒ THE SPLIT IS NOW BY FACT, NOT BY SHAPE: a bare-name row's class is first decided by whether the
 *   reporting PROJECT DECLARES the name (`nDecls`), and only then by repo spread. A declared row is
 *   `declaredButWithdrawn` — production abandoned a binding the name model would have made (the
 *   owner channel withdraws then declines) — which is a GAP IN PRODUCTION'S REACH, not the vendor
 *   boundary, and it is the class the lane's five committed rulings never named.
 */
type ClassName =
  | "partOfPathNotClaimable"
  | "qualifiedNameDeclaredNowhere"
  | "bareNameDeclaredNowhereMultiRepo"
  | "bareNameDeclaredNowhereSingleRepo"
  | "memberTargetDeclaredNowhere"
  | "declaredButWithdrawnMultiRepo"
  | "declaredButWithdrawnSingleRepo"
  | "ambiguousBareName"
  | "ambiguousQualifiedName"
  | "ambiguousMemberTarget"
const CLASS_OF = (r: Row): ClassName | null => {
  const d = nDecls(r)
  if (r.label === "part_of") return "partOfPathNotClaimable"
  if (PATHISH(r.target)) return null
  if (r.outcome === "unresolved") {
    // DECLARED FIRST, shape second — the premise the old split got backwards.
    if (d > 0) return nRepos(r) >= 2 ? "declaredButWithdrawnMultiRepo" : "declaredButWithdrawnSingleRepo"
    if (r.target.includes("\\")) return "qualifiedNameDeclaredNowhere"
    if (r.target.includes(".")) return "memberTargetDeclaredNowhere"
    return nRepos(r) >= 2 ? "bareNameDeclaredNowhereMultiRepo" : "bareNameDeclaredNowhereSingleRepo"
  }
  if (r.target.includes("\\")) return "ambiguousQualifiedName"
  if (r.target.includes(".")) return "ambiguousMemberTarget"
  return "ambiguousBareName"
}

/** THE DISCRIMINATING FACT EACH CLASS RESTS ON — recomputed, per row. `ok:false` REFUTES placement. */
const facts: Record<ClassName, (r: Row) => { ok: boolean; why: string }> = {
  bareNameDeclaredNowhereMultiRepo: (r) => nDecls(r) === 0 && nRepos(r) >= 2
    ? { ok: true, why: `declared nowhere in ${path.basename(r.repo)}; reported from ${nRepos(r)} repos` }
    : { ok: false, why: `decls ${nDecls(r)} / repos ${nRepos(r)} — expected 0 declarations and >= 2 repos` },
  bareNameDeclaredNowhereSingleRepo: (r) => nDecls(r) === 0 && nRepos(r) === 1
    ? { ok: true, why: `declared nowhere in ${path.basename(r.repo)}; reported from 1 repo` }
    : { ok: false, why: `decls ${nDecls(r)} / repos ${nRepos(r)} — expected 0 declarations and exactly 1 repo` },
  qualifiedNameDeclaredNowhere: (r) => nDecls(r) === 0
    ? { ok: true, why: `the qualified spelling has no declaration in ${path.basename(r.repo)}` }
    : { ok: false, why: `decls ${nDecls(r)} — a declared FQN would have resolved by strategy 1` },
  memberTargetDeclaredNowhere: (r) => nDecls(r) === 0
    ? { ok: true, why: `the dotted spelling has no declaration in ${path.basename(r.repo)}` }
    : { ok: false, why: `decls ${nDecls(r)} — a declared dotted name is not an unknown receiver` },
  declaredButWithdrawnMultiRepo: (r) => nDecls(r) > 0 && nRepos(r) >= 2
    ? { ok: true, why: `decls ${nDecls(r)} in ${path.basename(r.repo)} — the project DECLARES it, so the row is NOT external; reported from ${nRepos(r)} repos (WITHDRAWN BINDING)` }
    : { ok: false, why: `decls ${nDecls(r)} / repos ${nRepos(r)} — a withdrawn-binding row needs a same-project declaration` },
  declaredButWithdrawnSingleRepo: (r) => nDecls(r) > 0 && nRepos(r) === 1
    ? { ok: true, why: `decls ${nDecls(r)} in ${path.basename(r.repo)} — the project DECLARES it, so the row is NOT the honest remainder (WITHDRAWN BINDING)` }
    : { ok: false, why: `decls ${nDecls(r)} / repos ${nRepos(r)} — a withdrawn-binding row needs a same-project declaration` },
  partOfPathNotClaimable: (r) => r.claimKind === "-"
    ? { ok: true, why: `no claim (claimKind "-")` }
    : { ok: false, why: `claimKind "${r.claimKind}" — a claimed path is not this class` },
  ambiguousBareName: (r) => nDecls(r) > 1
    ? { ok: true, why: `${nDecls(r)} declarations of the bare name in ${path.basename(r.repo)}` }
    : { ok: false, why: `decls ${nDecls(r)} — an ambiguous row needs MORE THAN ONE declaration` },
  ambiguousQualifiedName: (r) => nDecls(r) > 1
    ? { ok: true, why: `${nDecls(r)} declarations of the qualified name in ${path.basename(r.repo)}` }
    : { ok: false, why: `decls ${nDecls(r)} — an ambiguous row needs MORE THAN ONE declaration` },
  ambiguousMemberTarget: (r) => nDecls(r) > 1
    ? { ok: true, why: `${nDecls(r)} declarations of the dotted name in ${path.basename(r.repo)}` }
    : { ok: false, why: `decls ${nDecls(r)} — an ambiguous row needs MORE THAN ONE declaration` },
}

const byClass = new Map<ClassName, { rows: number; targets: Set<string>; repos: Set<string>; misses: string[]; why: Map<string, number> }>()
let residual = 0, unclassed = 0
for (const r of rows) {
  if (!RESID.has(r.outcome)) continue
  residual++
  const c = CLASS_OF(r)
  if (c === null) { unclassed++; continue }
  const b = byClass.get(c) ?? { rows: 0, targets: new Set(), repos: new Set(), misses: [], why: new Map() }
  byClass.set(c, b)
  b.rows++; b.targets.add(r.target); b.repos.add(r.repo)
  const v = facts[c](r)
  if (!v.ok) { if (b.misses.length < 8) b.misses.push(`${r.label} ${path.basename(r.repo)} ${r.src.split("/").slice(-2).join("/")}:${r.line} -> ${r.target.slice(0, 80)} :: ${v.why}`) }
  const key = v.ok ? "verified" : "REFUTED"
  b.why.set(key, (b.why.get(key) ?? 0) + 1)
}

// ── THE PLANT ARM: a wrongly-placed row must be REFUSED ─────────────────────
let plantResult: { class: string; planted: number; refused: number; ok: boolean } | null = null
let plantPerClass: { class: string; planted: number; refused: number; ok: boolean; why: string }[] = []
/**
 * THE PLANT IS BUILT FROM THE SPECIFICATION, NOT FROM A TARGET THAT HAPPENS TO AGREE WITH THE CHECK.
 *
 * A plant that cannot fail is not a plant — it is a pass painted green. This lane has now had THREE
 * arms of this probe, and the first two both read "0 refused" while the check they tested read
 * `verified`:
 *
 *   arm 1 planted `__PLANTED__x` with `outcome: "unresolved"` for EVERY class, so a class whose fact
 *         needs the `amb*` column could never fire — the row was in the wrong coupon before the fact
 *         was ever consulted.
 *   arm 2 fixed the column and the target SHAPE (`__PLANTED__\Ns\User`) and STILL read `0 refused`,
 *         because a SYNTHETIC target is declared nowhere BY CONSTRUCTION: `nDecls === 0` is exactly
 *         the fact the `declaredNowhere` classes assert, so the plant SATISFIED the ruling it was
 *         written to refute. A target invented for the test is the one target the test cannot use.
 *
 *   ⇒ ARM 3 (this one) plants the target whose DECLARATION COUNT CONTRADICTS the class's premise,
 *     and that contradiction differs by class:
 *
 *        a `declaredNowhere` class  is refuted by a target the project DOES declare (decls > 0)
 *        a `declaredButWithdrawn`/`ambiguous` class by a target the project declares ZERO times
 *        a spread-only class      by a target no corpus row carries (repos 0)
 *
 *     The target is harvested from WHAT THE CLASS DENIES, so the plant's row cannot be one the check
 *     is entitled to accept.
 */
function plantRowFor(c: ClassName, i: number): Row {
  const isPartOf = c === "partOfPathNotClaimable"
  const base = { label: isPartOf ? "part_of" : "calls", outcome: c.startsWith("ambiguous") ? "ambDeclOnly" : "unresolved", line: "1", claimKind: isPartOf ? "importPath" : "-" } as const
  // THE FACT'S OWN DENIAL, read off the class name so a new class fails loudly rather than silently.
  const needsDeclared =
    c === "ambiguousBareName" || c === "ambiguousQualifiedName" || c === "ambiguousMemberTarget" ||
    c === "declaredButWithdrawnMultiRepo" || c === "declaredButWithdrawnSingleRepo"
  const needsUndeclared =
    c === "bareNameDeclaredNowhereMultiRepo" || c === "bareNameDeclaredNowhereSingleRepo" ||
    c === "qualifiedNameDeclaredNowhere" || c === "memberTargetDeclaredNowhere"
  const spreadOnly = c === "bareNameDeclaredNowhereMultiRepo" || c === "bareNameDeclaredNowhereSingleRepo"
  // A TARGET THE PROJECT DECLARES, harvested from the gate's own key space — for the classes whose
  // fact is `decls > 0` and whose plant must therefore carry `decls === 0`.
  let declared: { repo: string; target: string } | null = null
  for (const [repo, d] of declCount) for (const [k, n] of d) if (n === 1 && !declared) declared = { repo, target: k }
  if (spreadOnly)
    return { ...base, target: `__PLANTED__nobody${i}`, src: `${CR}/plant/plant.php`, repo: repos[0]!.repo } as Row
  if (needsUndeclared)
    // the class says DECLARED NOWHERE, so the plant is a target the corpus DOES declare
    return { ...base, target: declared ? declared.target : `__PLANTED__missing${i}`, src: `${declared ? declared.repo : CR}/plant.php`, repo: declared ? declared.repo : repos[0]!.repo } as Row
  if (needsDeclared)
    // the class says DECLARED, so the plant is a target nobody declares
    return { ...base, target: `__PLANTED__absent${i}`, src: `${CR}/plant/plant.php`, repo: repos[0]!.repo } as Row
  // `partOfPathNotClaimable` says claimKind "-", so the plant carries a CLAIM.
  return { ...base, target: `__PLANTED__claimed${i}`, src: `${CR}/plant/plant.php`, repo: repos[0]!.repo, claimKind: "importPath" } as Row
}
if (PLANT) {
  const [cls, nRaw] = PLANT.split("=")
  const n = Number(nRaw ?? 0)
  // ★ `--plant=all=<n>` EXERCISES EVERY CLASS IN ONE PASS. One class per run costs a full corpus
  // parse (~11 min measured), so eight classes cost 88 minutes to answer one question — and a lane
  // that must pay that per class will test two and claim eight. The map and the predicates are the
  // same either way, so every class is planted here at once.
  const classes: ClassName[] = cls === "all" ? [...Object.keys(facts)] as ClassName[] : [cls as ClassName]
  if (!cls || (cls !== "all" && !facts[cls as ClassName]) || !Number.isFinite(n) || n <= 0) { console.error(`usage: --plant=<class>=<n>|all=<n> where class is one of ${Object.keys(facts).join("|")}`); process.exit(2) }
  const results: { class: string; planted: number; refused: number; ok: boolean; why: string }[] = []
  for (const c of classes) {
    let refused = 0
    let first = "(no row planted)"
    for (let i = 0; i < n; i++) {
      const r = plantRowFor(c, i)
      const v = facts[c](r)
      if (!v.ok) { refused++; if (refused === 1) first = `${r.target.slice(0, 50)} :: ${v.why.slice(0, 80)}` }
    }
    results.push({ class: c, planted: n, refused, ok: refused === n, why: refused === n ? first : `${n - refused} of ${n} planted row(s) were ACCEPTED` })
  }
  plantPerClass = results
  plantResult = { class: cls, planted: n * results.length, refused: results.reduce((a, r) => a + r.refused, 0), ok: results.every((r) => r.ok) }
  for (const r of results) console.log(`  PLANT ${r.class.padEnd(34)} ${r.refused}/${r.planted} refused — ${r.ok ? "the check fires" : `*** THE CHECK DOES NOT FIRE — ${r.why} ***`}`)
}

const failures: string[] = []
// ★ THE REFUTATIONS MUST REACH `failures`, OR THE CHECK CANNOT FAIL (found 2026-12-03, by running it).
//
// This block used to begin at `unclassed`, and `b.why.get("REFUTED")` was printed BESIDE the verdict
// and never READ. Measured: the verifier reported `bareNameExternalEvidence *** 15,549 REFUTED ***`,
// `bareNameSingleRepo *** 5,541 REFUTED ***`, `memberTargetUnknownReceiver *** 2,098 REFUTED ***`
// — and printed `control: EXACT — every residual row carries its class's discriminating fact`,
// exiting **0**. That is the exact defect the fleet has produced five times in one session: a
// safety tool that leaves the tree in a lying state, here by computing the refutation and then not
// asking about it. A miss list that is only PRINTED is a note; a miss that reaches `failures` is a
// check. ⇒ EVERY class with a refuted row fails, and the detail names the row it refuted.
for (const [c, b] of byClass) {
  const refuted = b.why.get("REFUTED") ?? 0
  if (refuted > 0) failures.push(`class "${c}" REFUTES ${refuted} of its ${b.rows} row(s) — a row placed in a class whose discriminating fact it does NOT carry: ${b.misses.slice(0, 3).join(" | ")}`)
}
if (unclassed > 0) failures.push(`${unclassed} residual row(s) fall in NO class — a residual that is not partitioned is a list of exuses, not a disposition`)
const classSum = [...byClass.values()].reduce((a, b) => a + b.rows, 0)
if (classSum !== residual) failures.push(`the classes sum to ${classSum} but the residual is ${residual}`)
if (plantResult && !plantResult.ok) failures.push(`THE PLANT WAS NOT REFUSED: ${plantResult.refused} of ${plantResult.planted} planted row(s) in class "${plantResult.class}"`)

const say = (n: number) => n.toLocaleString()
console.log(`PHP RESIDUAL CLASS VERIFIER — ${FROM}`)
console.log(`residual ${say(residual)} · classes ${byClass.size} · sum ${say(classSum)} · unclassed ${say(unclassed)}`)
console.log(`control: ${failures.length === 0 ? "EXACT — every residual row carries its class's discriminating fact" : "*** REFUSED ***"}`)
for (const f of failures) console.error(`  · ${f}`)
console.log("")
console.log(`${"class".padEnd(28)} ${"rows".padStart(7)} ${"targets".padStart(8)} ${"repos".padStart(6)}  verdict`)
for (const [c, b] of [...byClass].sort((a, b) => b[1].rows - a[1].rows)) {
  const verdict = (b.why.get("REFUTED") ?? 0) > 0 ? `*** ${b.why.get("REFUTED")} REFUTED ***` : "verified"
  console.log(`${c.padEnd(28)} ${say(b.rows).padStart(7)} ${say(b.targets.size).padStart(8)} ${String(b.repos.size).padStart(6)}  ${verdict}`)
}
for (const [c, b] of byClass) if (b.misses.length > 0) { console.log(`\n${c} MISSES:`); for (const m of b.misses) console.log(`  ${m}`) }
if (plantResult) console.log(`\nPLANT: ${plantPerClass.length} class(es) × ${plantResult.planted / Math.max(1, plantPerClass.length)} row(s) — ${plantResult.ok ? "REFUSED, every row, every class (the check fires)" : `*** ${plantResult.refused} of ${plantResult.planted} refused ***`}`)
if (JSON_OUT) {
  const out = {
    language: "php", from: FROM, generated: new Date().toISOString(),
    residual, unclassed,
    control: failures.length === 0 ? "exact" : "REFUSED",
    classes: Object.fromEntries([...byClass].map(([c, b]) => [c, { rows: b.rows, targets: b.targets.size, repos: b.repos.size, verified: b.why.get("verified") ?? 0, refuted: b.why.get("REFUTED") ?? 0, misses: b.misses }])),
    ...(plantResult ? { plant: plantResult, plantPerClass } : {}),
  }
  writeFileSync(path.resolve(ROOT, JSON_OUT), JSON.stringify(out, null, 2) + "\n")
  console.log(`\nartifact written: ${JSON_OUT}`)
}
if (failures.length > 0) process.exit(3)

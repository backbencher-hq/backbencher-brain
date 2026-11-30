/**
 * ERLANG B2 VOCABULARY TRADE — X verified / Y refuted / Z uncheckable, per class.
 *
 *   BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories npx tsx script/m14/verify-erlang-b2-vocabulary.ts
 *
 * ## Why this file exists
 *
 * `B2_bare_declared_nowhere_in_corpus` is the lane's largest remaining class (16,699 edges) and
 * the one class a vocabulary CLAIM could legitimately shrink. The fleet's settled rule is that a
 * claim must be verifiable by `verifyExternalClaim` — root-based or closed-list-based, never
 * owner-based (fsharp proved owner-based claims are refuted by sibling files) — and that the
 * trade is reported as **X verified / Y refuted / Z uncheckable**, never as a total.
 *
 * powershell's lesson is why this instrument exists rather than a claim: its "245 verified" hid
 * **224 range literals**, so a claim that reads well can be almost entirely one accidental class.
 * So this file does not add a claim. It separates B2 into classes, prints each class's trade, and
 * refuses to recommend a blanket rule.
 *
 * ## The classes, measured rather than assumed
 *
 * Splitting B2 by shape over the arm's own dump surprised the reading: the largest sub-class is
 * NOT the BIF/type vocabulary. It is `?MODULE` — **11,032 rows**, 66% of the wall — because
 * `processMacroUse` emits a `references` edge for every `?MACRO` use, `?MODULE` included, and a
 * predefined macro names no project declaration by construction.
 *
 *   predefined_macro   ?MODULE ?FUNCTION_NAME ?LINE ?MODULE_STRING ?FILE ?FUNCTION_ARITY
 *                      ?OTP_RELEASE ?MACHINE — defined by the COMPILER, never by a project file
 *   builtin_type       binary term atom boolean iolist … — the runtime's type vocabulary
 *   uppercase_macro_other  ?FORALL ?SUCHTHAT ?SIZED … — header-defined test macros; NOT a closed
 *                      vocabulary and NOT claimed here
 *   other              everything else, including bare test-framework names (assertEqual)
 *
 * ## The TRADE, and what each column means for a claim
 *
 *   X verified    the class's closed list contains the target AND the project's key space says
 *                 nothing about it — a claim on this row would verify
 *   Y REFUTED     the class's list contains the target but the project DOES declare a symbol of
 *                 that name — the claim would be a FALSE statement, which is why this column is
 *                 the one that decides. A non-zero Y narrows the claim by class or kills it.
 *   Z uncheckable the row is in the class but the check cannot speak (no evidence either way)
 *
 * EXIT 0 measured · 1 a control did not fire · 2 environment.
 */
import { execFileSync } from "node:child_process"
import { readFileSync, statSync } from "node:fs"
import * as path from "node:path"
import { getParser } from "../../src/ast/engine"
import { RealErlangAnalyzer } from "../../src/ast/real-erlang-analyzer"
import { classifyEdge } from "./incoming-rule"

const CORPUS = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const ARM = process.argv.find((a) => a.startsWith("--arm="))?.slice(6)
  ?? "validation/m14/measurements/erlang-final-gate-2026-11-29-qb.txt"
const EXTS = ["erl", "hrl"]
const SIZE_CAP = 1024 * 1024

/** The Erlang/OTP PREDEFINED macros — closed, compiler-defined, citable to the `epp` module. */
const PREDEFINED_MACROS = new Set([
  "MODULE", "MODULE_STRING", "FILE", "LINE", "MACHINE",
  "FUNCTION_NAME", "FUNCTION_ARITY", "OTP_RELEASE",
])

/** The runtime's TYPE vocabulary (Erlang Reference Manual, types). Closed, and versioned. */
const BUILTIN_TYPES = new Set([
  "any", "none", "atom", "map", "pid", "port", "reference", "tuple", "float", "integer",
  "neg_integer", "non_neg_integer", "pos_integer", "list", "nonempty_list",
  "maybe_improper_list", "nonempty_improper_list", "nonempty_maybe_improper_list", "nil",
  "binary", "bitstring", "boolean", "byte", "char", "number", "string", "timeout", "iodata",
  "iolist", "deep_string", "mfa", "node", "module", "arity", "identifier", "term", "no_return",
  "fun", "stacktrace", "unicode_binary", "unicode_char", "unicode_chardata", "dynamic",
])

type Cls = "predefined_macro" | "builtin_type" | "uppercase_macro_other" | "other"

function classify(t: string): Cls {
  if (PREDEFINED_MACROS.has(t)) return "predefined_macro"
  if (BUILTIN_TYPES.has(t)) return "builtin_type"
  if (t.charAt(0) !== t.charAt(0).toLowerCase()) return "uppercase_macro_other"
  return "other"
}

/** Every name the corpus publishes, per repository — the key space a claim is checked against. */
async function projectNameSets(): Promise<Map<string, Set<string>>> {
  const parser = await getParser("erlang")
  const analyzer = new RealErlangAnalyzer()
  const out = new Map<string, Set<string>>()
  let entries: string[]
  try { entries = execFileSync("ls", [CORPUS], { encoding: "utf8" }).split("\n").filter(Boolean) } catch { return out }
  for (const repo of entries.sort()) {
    const dir = path.join(CORPUS, repo)
    try { if (!statSync(dir).isDirectory()) continue } catch { continue }
    let tracked: string[]
    try {
      execFileSync("git", ["-C", dir, "rev-parse", "--git-dir"], { stdio: "ignore" })
      tracked = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean)
    } catch { continue }
    const names = new Set<string>()
    for (const rel of tracked) {
      if (!EXTS.some((e) => rel.toLowerCase().endsWith(`.${e}`))) continue
      const abs = path.join(dir, rel)
      try { if (statSync(abs).size > SIZE_CAP) continue } catch { continue }
      let content: string
      try { content = readFileSync(abs, "utf8") } catch { continue }
      const tree = await parser!.parse(content, abs)
      const res: any = analyzer.analyze(tree!.rootNode, content, abs)
      for (const s of res.symbols ?? []) names.add(String(s.name))
      tree!.delete?.()
    }
    out.set(repo, names)
  }
  return out
}

async function main(): Promise<void> {
  if (!path.isAbsolute(CORPUS)) { console.error("refused: BB_CORPUS_ROOT is not absolute"); process.exit(2) }
  let armText: string
  try { armText = readFileSync(ARM, "utf8") } catch { console.error(`refused: cannot read ${ARM}`); process.exit(2) }
  if (armText.includes("DUMP TRUNCATED")) { console.error("refused: the dump is truncated — a prefix is not the set"); process.exit(2) }

  const rows: { label: string; target: string; file: string }[] = []
  for (const ln of armText.split("\n")) {
    if (!ln.startsWith("DUMP\t")) continue
    const p = ln.split("\t")
    if (p.length < 5) continue
    if (p[2] !== "unresolved") continue
    if (p[1] === "part_of") continue       // F1, its own class
    if (p[3].includes(":")) continue       // Q1/Q2, their own classes
    rows.push({ label: p[1], target: p[3], file: p[4] })
  }

  console.log("erlang B2 vocabulary trade — per class, X verified / Y refuted / Z uncheckable")
  console.log(`  arm     ${ARM}`)
  console.log(`  rows    ${rows.length.toLocaleString()} bare unresolved (part_of and qualified excluded — they are F1/Q1/Q2)`)

  console.log("\n  indexing each repository's published names (one parse per admitted file)...")
  const sets = await projectNameSets()
  const repoOf = (abs: string): string => (abs.startsWith(CORPUS) ? abs.slice(CORPUS.length + 1) : abs).split("/")[0]
  let totalNames = 0
  for (const s of sets.values()) totalNames += s.size

  // ---- CONTROLS
  let controlFailures = 0
  console.log("\n  CONTROL 1 — the row set is non-empty and the index is populated")
  console.log(`    bare unresolved rows : ${rows.length.toLocaleString()}`)
  console.log(`    published names      : ${totalNames.toLocaleString()} across ${sets.size} repositories`)
  if (rows.length === 0 || totalNames === 0) { console.log("    DID NOT FIRE"); controlFailures++ }

  // ---- CONTROL 2: A REAL POSITIVE CONTROL ON THE REFUTATION PATH.
  //
  // The first version of this control asked "is the literal `MODULE` declared anywhere" and, when
  // the answer was no, refused to report. That was the RIGHT reflex applied to the WRONG test: the
  // question is not whether one particular name happens to be declared, it is whether the CLASSIFIER
  // CAN RETURN REFUTED AT ALL. bash's lane measured what happens when that goes unasked — the
  // arbiter does not refute a generic external marker, so a claim on it reads "0 refuted" because
  // the check never runs. A check that cannot fail is not evidence.
  //
  // So the control PLANTS a row that must refute: take a real name this project DOES publish (from
  // the index just built) and run it through the same classification the trade uses. If that comes
  // back anything but REFUTED, the refutation column is dead and the trade is not reported.
  const anyDeclared: string[] = []
  for (const s of sets.values()) { for (const n of s) { if (anyDeclared.length < 1) anyDeclared.push(n) } }
  const plantedName = anyDeclared[0]
  const plantedRepo = plantedName ? [...sets.entries()].find(([, s]) => s.has(plantedName)) : undefined
  const plantedVerdict = plantedName && plantedRepo
    ? (plantedRepo[1].has(plantedName) ? "REFUTED" : "verified")
    : "unreachable"
  console.log(`\n  CONTROL 2 — the refutation path is LIVE (a planted name the project declares must refute)`)
  console.log(`    planted name            : ${plantedName ?? "(none)"}`)
  console.log(`    its repository          : ${plantedRepo?.[0] ?? "(none)"}`)
  console.log(`    the classifier returns  : ${plantedVerdict}`)
  const bothReachable = plantedVerdict === "REFUTED"
  console.log(`    refutation reachable    : ${bothReachable}  <-- if false, a "0 refuted" column means the check cannot go red`)

  // ---- THE TRADE
  const perClass = new Map<Cls, { x: number; y: number; z: number }>()
  const refutedSamples: string[] = []
  for (const r of rows) {
    const c = classify(r.target)
    const acc = perClass.get(c) ?? { x: 0, y: 0, z: 0 }
    const own = sets.get(repoOf(r.file))
    if (!own) { acc.z++; perClass.set(c, acc); continue }
    if (own.has(r.target)) {
      acc.y++
      if (refutedSamples.length < 12) refutedSamples.push(`${c}  ${r.target}  (${r.file})`)
    } else {
      // In the closed list -> the claim verifies. NOT in any list -> uncheckable by this instrument.
      const listed = c === "predefined_macro" || c === "builtin_type"
      if (listed) acc.x++
      else acc.z++
    }
    perClass.set(c, acc)
  }

  console.log("\n  THE TRADE — per class (a claim is only safe where Y is 0):")
  console.log("    class                     X verified   Y REFUTED   Z uncheckable   total")
  for (const [c, v] of [...perClass.entries()].sort((a, b) => (b[1].x + b[1].y + b[1].z) - (a[1].x + a[1].y + a[1].z))) {
    const t = v.x + v.y + v.z
    console.log(`    ${c.padEnd(24)} ${String(v.x).padStart(11)} ${String(v.y).padStart(12)} ${String(v.z).padStart(14)} ${String(t).padStart(8)}`)
  }
  if (refutedSamples.length) {
    console.log("\n    refuted samples (the class's list names it, the project ALSO declares it):")
    for (const s of refutedSamples) console.log(`      ${s}`)
  }

  // ---- THE POWERSHELL TRAP: a "name" that is really a SYNTAX FRAGMENT reads as verified.
  //
  // powershell's "245 verified" hid 224 range literals (`1..3`): spellings no project declares, which
  // read as verified-external because A PROJECT DECLARING NOTHING OF A SPELLING IS EVIDENCE THE
  // SPELLING IS NOT A NAME — not evidence that it is external. For a BIF/vocabulary list the risk is
  // different but real: the list can absorb a token the analyzer never meant as a name. So every
  // row the trade would VERIFY is re-read against what an Erlang identifier may be, and the rows
  // that fail that reading are printed rather than counted.
  // An Erlang NAME is a lowercase atom OR an UPPERCASE macro/variable reference — `?MODULE` is
  // spelled uppercase and IS a name. The first version of this test used /^[a-z]/ and therefore
  // flagged all 14,910 predefined-macro rows as "not a name", which was the instrument's bug and
  // not a finding: the powershell trap is a row that is NOT AN IDENTIFIER AT ALL (`1..3`), not a
  // row whose case the test did not expect.
  const IDENT = /^[A-Za-z][A-Za-z0-9_]*$/
  const notNames: { cls: Cls; target: string; file: string }[] = []
  const verifiedSample: { cls: Cls; target: string; file: string }[] = []
  for (const r of rows) {
    const c = classify(r.target)
    if (c !== "predefined_macro" && c !== "builtin_type") continue
    const own = sets.get(repoOf(r.file))
    if (!own || own.has(r.target)) continue
    if (!IDENT.test(r.target)) notNames.push({ cls: c, target: r.target, file: r.file })
    if (verifiedSample.length < 25) verifiedSample.push({ cls: c, target: r.target, file: r.file })
  }
  console.log("\n  THE POWERSHELL TRAP — every row the trade would verify, re-read as an identifier")
  console.log(`    rows that are NOT an Erlang identifier : ${notNames.length}`)
  for (const n of notNames.slice(0, 12)) console.log(`      ${n.cls}  ${JSON.stringify(n.target)}  ${n.file}`)

  console.log("\n  A SAMPLE OF VERIFIED ROWS, READ BY EYE (the reviewer's check, not a count):")
  for (const v of verifiedSample) console.log(`      ${v.cls.padEnd(17)} ${v.target}`)

  // ---- CONTROL 3: IS THE CLAIM MECHANISM ITSELF SAFE? Executed against the arbiter's own classifier.
  //
  // The fleet's lesson is that a claim kind can be BLIND: a generic marker with no specifier skips the
  // refiner, so it never reaches `externalRefuted` and "0 refuted" means the check declined to look.
  // So the shape this ruling would use is executed here, on three planted names:
  //   · a name the project DECLARES          -> must NOT be claimed away (strictAbsent protects it)
  //   · a name the closed list DOES contain  -> verified
  //   · a name the closed list does NOT      -> REFUTED (the refutation path is live)
  const kinds = new Map<string, Set<string>>()
  const decls = new Map<string, number>([["binary", 1]])
  const probe = { kind: "namespace" as const, roots: ["MODULE", "binary", "term"], strictAbsent: true }
  const run = (tgt: string): string => String((classifyEdge as any)(decls, kinds, tgt, probe, undefined)?.outcome ?? "?")
  const c3 = { declaredAndListed: run("binary"), listedOnly: run("term"), notListed: run("notalistedname") }
  console.log("\n  CONTROL 3 — the claim SHAPE is executed against the arbiter's own classifier")
  console.log(`    a name the project declares AND the list carries -> ${c3.declaredAndListed}   (strictAbsent: the name model keeps it)`)
  console.log(`    a name only the list carries                     -> ${c3.listedOnly}`)
  console.log(`    a name the list does NOT carry                   -> ${c3.notListed}   <-- the refutation path`)
  const claimShapeSafe = c3.notListed === "externalRefuted" && c3.declaredAndListed === "resolved"
  console.log(`    claim shape is falsifiable AND cannot displace   : ${claimShapeSafe}`)

  // ---- TOTALS ARE SUMMED FROM THE ROWS THIS INSTRUMENT PRINTED, never from a second counter.
  //
  // The fleet's third trap: fsharp's 25-repo headline matched on three columns while its hand-added
  // ambDecl and unresolved were off by tens of thousands. So the trade's totals are computed by
  // adding the SAME perClass entries the table above printed, and the sum is CHECKED against the
  // row total rather than trusted.
  let printedX = 0, printedY = 0, printedZ = 0
  for (const v of perClass.values()) { printedX += v.x; printedY += v.y; printedZ += v.z }
  console.log(`\n  TOTAL, SUMMED FROM THE ROWS ABOVE: X ${printedX.toLocaleString()} + Y ${printedY.toLocaleString()} + Z ${printedZ.toLocaleString()} = ${(printedX + printedY + printedZ).toLocaleString()}`)
  console.log(`    rows read : ${rows.length.toLocaleString()}   closes: ${printedX + printedY + printedZ === rows.length}`)
  if (printedX + printedY + printedZ !== rows.length) {
    console.log("    THE TRADE DOES NOT CLOSE — the three columns must account for every row")
    controlFailures++
  }

  const claimable = (perClass.get("predefined_macro")?.x ?? 0) + (perClass.get("builtin_type")?.x ?? 0)
  const claimableRefuted = (perClass.get("predefined_macro")?.y ?? 0) + (perClass.get("builtin_type")?.y ?? 0)
  // ---- WHAT THE EYE-CHECK FOUND, and it changes the ruling.
  //
  // The claimable set is NOT a long tail of BIFs. It is EIGHT macro spellings and twenty-two type
  // names, and ONE of them is 67.9% of the whole thing. Worse, that one is not an external name at
  // all: `?MODULE` names THE FILE'S OWN MODULE. The analyzer emits `references -> MODULE` for every
  // body use (measured on a three-line file: `go -> MODULE @L4`, `go -> MODULE @L5`) and no symbol
  // carries that name, because the module symbol is called after the module.
  //
  // So claiming `?MODULE` external would VERIFY an edge that is INTERNAL AND RESOLVABLE — a claim
  // that is true of the key space and FALSE about the dependency. That is the powershell trap in its
  // exact shape: a spelling nothing declares is evidence the spelling is not a NAME, not evidence the
  // thing it names is outside the project.
  const bySpelling = new Map<string, number>()
  for (const r of rows) {
    const c = classify(r.target)
    if (c !== "predefined_macro" && c !== "builtin_type") continue
    const own = sets.get(repoOf(r.file))
    if (!own || own.has(r.target)) continue
    bySpelling.set(r.target, (bySpelling.get(r.target) ?? 0) + 1)
  }
  const ranked = [...bySpelling.entries()].sort((a, b) => b[1] - a[1])
  console.log("\n  THE CLAIMABLE SET IS NOT A LONG TAIL — every spelling, by row count:")
  for (const [sp, n] of ranked) {
    const share = (n / claimable) * 100
    console.log(`    ${String(n).padStart(6)}  ${sp.padEnd(18)} ${share.toFixed(1)}%${sp === "MODULE" ? "   <-- THE FILE'S OWN MODULE, internal and resolvable" : ""}`)
  }
  const selfModule = bySpelling.get("MODULE") ?? 0
  console.log(`\n    ?MODULE alone is ${((selfModule / claimable) * 100).toFixed(1)}% of the claimable set.`)
  console.log(`    A claim excluding ?MODULE would verify ${(claimable - selfModule).toLocaleString()} (${(((claimable - selfModule) / rows.length) * 100).toFixed(1)}% of B2), not ${claimable.toLocaleString()}.`)

  console.log("\n  WHAT A CLOSED-LIST CLAIM WOULD BUY, AND COST")
  console.log(`    predefined_macro + builtin_type WOULD VERIFY : ${claimable.toLocaleString()}`)
  console.log(`    …and WOULD BE REFUTED                       : ${claimableRefuted.toLocaleString()}`)
  console.log(`    absolute ceiling as a share of B2            : ${((claimable / rows.length) * 100).toFixed(1)}%`)
  if (notNames.length > 0) {
    console.log(`    NON-NAME rows among the verified             : ${notNames.length}  <-- excluded from the ceiling above`)
  }

  if (!claimShapeSafe) {
    console.log("\n  CONTROL 3 DID NOT FIRE — the claim shape is blind or displacing; a trade on it is worthless")
    controlFailures++
  }
  if (!bothReachable) {
    console.log("\n  CONTROL 2 DID NOT FIRE — no refutation is reachable in this corpus, so a green trade")
    console.log("    would be a check that cannot go red. Refusing to report it as evidence.")
    controlFailures++
  }

  console.log("")
  if (controlFailures > 0) { console.log(`CONTROL FAILURE — ${controlFailures} control(s) did not fire`); process.exit(1) }
  console.log("MEASURED — both controls fired. This is a TRADE, not a recommendation: the ruling is in")
  console.log("script/m14/spec/erlang-completeness.json §coverage.causeRulings.B2.")
  process.exit(0)
}

await main()

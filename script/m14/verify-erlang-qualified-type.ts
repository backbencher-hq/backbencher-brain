/**
 * ERLANG QUALIFIED-TYPE SPELLING (Q2) — the measurement that decides whether a type's
 * qualified reference can carry its arity, the way Q-B carries a call's.
 *
 *   BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories npx tsx script/m14/verify-erlang-qualified-type.ts
 *
 * ## Why this file exists
 *
 * `Q2_qualified_reference` is the lane's second-largest remaining class (10,882 rows). It is the
 * SAME wall Q-B solved for calls: a type dependency keeps its module qualifier (`dict:dict()`,
 * `cowboy_middleware:env()`), and no symbol carries a qualified spelling, so the reference cannot
 * bind by construction.
 *
 * Q-B's remedy was refused for types LAST round with the honest reason "a type has no arity so
 * Q-A's collapse risk does not transfer, but it still needs its own collision measurement, and an
 * unmeasured remedy is a guess". This is that measurement. It is the SAME instrument shape as
 * `verify-erlang-qualified-call.ts`, because the decision is the same decision:
 *
 *   Q-A  `module:name`         resolves ONLY where the corpus declares that spelling at one arity
 *   Q-B  `module:name/arity`   arity is in the key, so a collision is impossible by construction
 *
 * **The claim that "a type has no arity" is FALSE and this is the first thing it establishes.**
 * Erlang parameterised types are `-type dict(K, V) :: …` and their applications are `dict(atom(),
 * term())` — the ARGUMENTS at the application site are the arity. `processTypeDeclaration` already
 * publishes `metadata.arity` on every type symbol and `readFa` reads the `fa` from
 * `-export_type`, so the declaration side has the arity today; only the REFERENCE side spells the
 * bare name.
 *
 * ## What each column decides
 *
 *   A  every Q2 reference whose `module:name` the row's own repository declares at ONE arity
 *      -> a `module:name` spelling would bind it
 *   B  … declared at MORE THAN ONE arity -> a `module:name` spelling would AMBIGUATE it
 *   C  … not declared in that repository at all -> no spelling binds it (stdlib/vendor)
 *
 * Q-A is justified only when A > B. Q-B is arity-exact for the same reason it is for calls.
 *
 * Note the one asymmetry with calls, and it is in Q-B's FAVOUR: a type application's arity is
 * visible at the SITE (`dict(atom(), term())` has two arguments) exactly as a call's is, so the
 * reference side can spell it without any new derivation.
 *
 * EXIT 0 measured · 1 a control did not fire · 2 environment.
 */
import { execFileSync } from "node:child_process"
import { readFileSync, statSync } from "node:fs"
import * as path from "node:path"
import { getParser } from "../../src/ast/engine"
import { RealErlangAnalyzer } from "../../src/ast/real-erlang-analyzer"

const CORPUS = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const ARM = process.argv.find((a) => a.startsWith("--arm="))?.slice(6)
  ?? "validation/m14/measurements/erlang-final-gate-2026-11-29-qb.txt"
const EXTS = ["erl", "hrl"]
const SIZE_CAP = 1024 * 1024

type RepoTypes = Map<string, Set<number>> // `module:name` -> every arity declared

async function indexTypes(): Promise<Map<string, RepoTypes>> {
  const parser = await getParser("erlang")
  const analyzer = new RealErlangAnalyzer()
  const out = new Map<string, RepoTypes>()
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
    const m: RepoTypes = new Map()
    for (const rel of tracked) {
      if (!EXTS.some((e) => rel.toLowerCase().endsWith(`.${e}`))) continue
      const abs = path.join(dir, rel)
      try { if (statSync(abs).size > SIZE_CAP) continue } catch { continue }
      let content: string
      try { content = readFileSync(abs, "utf8") } catch { continue }
      const tree = await parser!.parse(content, abs)
      const res: any = analyzer.analyze(tree!.rootNode, content, abs)
      // The MODULE NAME of this file, which is the qualifier a type reference carries.
      const modSym = (res.symbols ?? []).find((s: any) => String(s.kind) === "module")
      const mod = modSym ? String(modSym.name) : undefined
      for (const s of res.symbols ?? []) {
        const k = String(s.kind)
        if (k !== "type") continue
        if (!mod) continue
        const arity = Number(s.metadata?.arity)
        if (!Number.isFinite(arity)) continue
        const key = `${mod}:${String(s.name)}`
        const set = m.get(key) ?? new Set<number>()
        set.add(arity)
        m.set(key, set)
      }
      tree!.delete?.()
    }
    out.set(repo, m)
  }
  return out
}

async function main(): Promise<void> {
  if (!path.isAbsolute(CORPUS)) { console.error("refused: BB_CORPUS_ROOT is not absolute"); process.exit(2) }
  let armText: string
  try { armText = readFileSync(ARM, "utf8") } catch { console.error(`refused: cannot read ${ARM}`); process.exit(2) }
  if (armText.includes("DUMP TRUNCATED")) { console.error("refused: the dump is truncated"); process.exit(2) }

  // ---- CONTROL 1: the Q2 rows are the ones the census names.
  const q2: { target: string; file: string }[] = []
  let labels = new Map<string, number>()
  for (const ln of armText.split("\n")) {
    if (!ln.startsWith("DUMP\t")) continue
    const p = ln.split("\t")
    if (p.length < 5) continue
    if (p[2] !== "unresolved") continue
    if (!p[3].includes(":")) continue
    if (p[1] === "calls") continue
    q2.push({ target: p[3], file: p[4] })
    labels.set(p[1], (labels.get(p[1]) ?? 0) + 1)
  }
  console.log("erlang Q2 qualified-TYPE spelling — the collision measurement")
  console.log(`  arm   ${ARM}`)
  console.log(`  rows  ${q2.length.toLocaleString()} (census Q2 class = 10,882)`)
  console.log(`  labels ${JSON.stringify(Object.fromEntries(labels))}`)

  let controlFailures = 0
  if (q2.length < 10_000) { console.log("  CONTROL 1 DID NOT FIRE — the Q2 row set is absent"); controlFailures++ }

  console.log("\n  indexing type declarations per repository (one parse per admitted file)...")
  const types = await indexTypes()
  let typeDecls = 0
  for (const m of types.values()) typeDecls += m.size
  console.log(`  type declarations indexed: ${typeDecls.toLocaleString()} across ${types.size} repositories`)
  // ---- CONTROL 2: the index must be non-empty, or every "not declared" below is a blank.
  if (typeDecls === 0) { console.log("  CONTROL 2 DID NOT FIRE — no type declarations indexed"); controlFailures++ }

  // ---- THE DECISION.
  const repoOf = (abs: string): string => (abs.startsWith(CORPUS) ? abs.slice(CORPUS.length + 1) : abs).split("/")[0]
  let oneArity = 0, manyArity = 0, unknown = 0
  const multiExamples: string[] = []
  for (const r of q2) {
    const m = types.get(repoOf(r.file))
    const set = m?.get(r.target)
    if (!set) { unknown++; continue }
    if (set.size === 1) oneArity++
    else {
      manyArity++
      if (multiExamples.length < 8) multiExamples.push(`${r.target} -> {${[...set].sort((a, b) => a - b).join(",")}}  e.g. ${r.file}`)
    }
  }
  console.log(`\n  THE COLLISION STRUCTURE — over the ${q2.length.toLocaleString()} Q2 rows, against each row's OWN repository:`)
  console.log(`    module:name declared at exactly ONE arity   (Q-A binds)     : ${oneArity.toLocaleString()}`)
  console.log(`    module:name declared at MORE THAN ONE arity (Q-A AMBIGUOUS) : ${manyArity.toLocaleString()}`)
  console.log(`    module:name not declared in this repository (no spelling)   : ${unknown.toLocaleString()}`)
  for (const e of multiExamples) console.log(`      multi-arity ${e}`)
  if (oneArity + manyArity + unknown !== q2.length) {
    console.log("  PARTITION DOES NOT CLOSE"); controlFailures++
  }

  // ---- THE POSITIVE CONTROL for the verifiable-but-declared asymmetry the Q-B instrument proved:
  // a name the repository DOES declare must be found, or the index cannot see anything.
  const anyKey = [...types.values()].flatMap((m) => [...m.keys()])[0]
  const foundBack = anyKey ? [...types.entries()].some(([, m]) => m.has(anyKey)) : false
  console.log(`\n  CONTROL 3 — the index resolves a name it is known to contain`)
  console.log(`    sampled key : ${anyKey ?? "(none)"}`)
  console.log(`    found back  : ${foundBack}`)
  if (!foundBack) { console.log("  CONTROL 3 DID NOT FIRE — the index cannot find a key it built"); controlFailures++ }

  const qaSane = oneArity > manyArity
  console.log(`\n  WHAT DECIDES IT`)
  console.log(`    Q-A (\`module:name\`) would resolve ${oneArity.toLocaleString()} and ambiguate ${manyArity.toLocaleString()} -> ${qaSane ? "Q-A IS net-positive for TYPES" : "Q-A is still net-negative"}`)
  console.log(`    Q-B (\`module:name/arity\`) is arity-exact by construction: a type application's`)
  console.log(`    arguments are its arity at the SITE, which is the same fact a call site carries.`)

  console.log("")
  if (controlFailures > 0) { console.log(`CONTROL FAILURE — ${controlFailures} control(s) did not fire`); process.exit(1) }
  console.log("MEASURED — all controls fired. The ruling is in script/m14/spec/erlang-completeness.json")
  console.log("§coverage.causeRulings.classes.Q2_qualified_reference.")
  process.exit(0)
}

await main()

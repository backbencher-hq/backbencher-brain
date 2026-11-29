/**
 * KOTLIN OVERRIDES — DOES THE LEAF BIND TO THE ANCESTOR, OR TO THE OVERRIDING MEMBER ITSELF?
 *
 * ## The question this exists to answer
 *
 * KDJ-14 moved every `overrides` target from `Owner.member` to the bare member leaf, following the
 * remedy twelve other lanes ship (`localEdgeName`, override-context.ts:175). Measured on Exposed the
 * type went from `5,101 edges / 7 resolved` on the whole population to **2,405 / 2,405 = 100%** on
 * the same repository.
 *
 * **A 100% RATE IS NOT HEALTH.** The leaf `primaryKey` is published by the OVERRIDING type as a
 * symbol, and the resolver binds a target against DECLARATIONS — so when the declaring ancestor
 * lives in another file and only the overriding member is declared under that leaf in the project,
 * the gate can report `resolved` while the edge points at the member it came FROM. That is not an
 * override edge with a verified ancestor; it is a SELF-LOOP wearing a resolved column. Groovy's
 * lane established the rule on 2026-11-29; this probe measures it for kotlin rather than assuming
 * either answer.
 *
 * ## What it measures, and against which key space
 *
 * For every `overrides` edge the analyzer emits, it asks the gate's own question — "how many
 * declarations in THIS PROJECT answer this target?" — and then splits the answer by WHOSE
 * declaration it is:
 *
 *   ancestor    the unique declaration of the leaf is owned by `metadata.declaringType`, i.e. the
 *               edge verifies the override claim it makes. THIS is the number that is progress.
 *   self        the unique declaration is owned by the edge's own SOURCE owner, i.e. the leaf bound
 *               to the overriding member. RESOLVED BY THE GATE, and named nothing new.
 *   ambiguous   more than one declaration answers, so the gate reads ambiguous (not resolved).
 *   absent      no declaration answers the leaf at all.
 *
 * The SOURCE spelling is `Owner.member` (`annotations[].source`) — the analyzer keeps it, so the
 * probe can compare the two owners directly instead of re-deriving either.
 *
 * ## Why it is a probe and not a gate
 *
 * It reads the analyzer's own output, not the gate's verdict, so it cannot launder anything: the
 * split is computed from the published rows and the published symbols of the SAME run. Its numbers
 * are quoted in docs/analyzers/kotlin.md §overrides and in the lane's review page, with the
 * population printed beside them.
 *
 * USAGE
 *   BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
 *     npx tsx script/m14/tmp/kotlin-overrides-self-resolution-probe.ts --repo=Exposed [--cap=N]
 */
import * as path from "path"
import { readdirSync, statSync } from "fs"

const ROOT = path.resolve(process.env.BB_M14_ROOT ?? process.cwd())
const CORPUS = process.env.BB_CORPUS_ROOT ?? "<corpus-root>/bb_tests/repositories"
const repoArg = process.argv.find((a) => a.startsWith("--repo="))
const REPO = repoArg ? repoArg.slice("--repo=".length) : "Exposed"
const capArg = process.argv.find((a) => a.startsWith("--cap="))
const CAP = capArg ? Number.parseInt(capArg.slice("--cap=".length), 10) : 0

/** every admitted .kt/.kts file of the repository, in a stable order */
function walk(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir)) {
    if (entry === ".git" || entry === "build" || entry === "node_modules") continue
    const full = path.join(dir, entry)
    let st
    try {
      st = statSync(full)
    } catch {
      continue
    }
    if (st.isDirectory()) walk(full, out)
    else if (st.size <= 1024 * 1024 && (full.endsWith(".kt") || full.endsWith(".kts"))) out.push(full)
  }
}

/** the owner half of an `Owner.member` source spelling, or "" when the source is unqualified */
function ownerOf(source: string): string {
  const dot = source.lastIndexOf(".")
  return dot > 0 ? source.slice(0, dot) : ""
}

async function main(): Promise<void> {
  const repoDir = path.join(CORPUS, REPO)
  const files: string[] = []
  walk(repoDir, files)
  files.sort()
  const population = files.length
  const measured = CAP > 0 ? files.slice(0, CAP) : files

  const { parseFile } = await import("../../../src/ast/pool-worker")

  // ── pass 1: the PROJECT key space the gate resolves against — bare name -> declaration owners.
  // A declaration's OWNER is `ownerName` (member of a type) or the symbol's own name (a type or a
  // top-level declaration, which owns itself in this model).
  const declarationsOf = new Map<string, Set<string>>()
  // name -> the FILES declaring it, because the gate's own-file tie-break reads the edge's file.
  const declarationSites = new Map<string, Set<string>>()
  // (file \0 name) -> the owners declaring that name IN THAT FILE — the tie-break's evidence.
  const declaredInFileByOwner = new Map<string, Set<string>>()
  const rawEdges: { file: string; source: string; target: string; declaringType: string }[] = []
  let parsed = 0
  let failed = 0
  let overrideEdges = 0

  for (const f of measured) {
    let r: any
    try {
      r = await parseFile(f, repoDir, { projectRoot: repoDir } as any)
    } catch {
      failed++
      continue
    }
    if (!r) {
      failed++
      continue
    }
    parsed++
    for (const s of r.symbols ?? []) {
      if (!s || typeof s.name !== "string" || s.name.length === 0) continue
      // THE GATE'S OWN KEY SPACE, AND THE FILE IS PART OF IT. `incoming-rule.ts:2352` applies the
      // OWN-FILE TIE-BREAK before the count decides anything: "if the row's own file declares the
      // target, production binds it — the project's OTHER declarations do not make it ambiguous".
      // A probe that counted names ACROSS the project without the file would report an ambiguity
      // the gate does not have (it did, at 2,347, against the gate's 0), so the file is carried.
      const owner = typeof s.ownerName === "string" && s.ownerName.length > 0 ? s.ownerName : s.name
      let set = declarationsOf.get(s.name)
      if (!set) declarationsOf.set(s.name, (set = new Set()))
      set.add(owner)
      const fk = `${f}\u0000${s.name}`
      let byOwner = declaredInFileByOwner.get(fk)
      if (!byOwner) declaredInFileByOwner.set(fk, (byOwner = new Set()))
      byOwner.add(owner)
      let sites = declarationSites.get(s.name)
      if (!sites) declarationSites.set(s.name, (sites = new Set()))
      sites.add(f)
    }
    for (const rel of r.relationships ?? []) {
      if (String(rel?.type ?? "") !== "overrides") continue
      overrideEdges++
      const md = rel.metadata ?? {}
      const declaringType = String(md.declaringType ?? md.overrideParent ?? "")
      rawEdges.push({
        file: f,
        source: String(rel.source ?? ""),
        target: String(rel.target ?? ""),
        declaringType,
      })
    }
  }

  // ── pass 2: the split. The gate's rule is the one production uses: resolved when the name has
  // exactly ONE declaration in the project (a qualifiedName-exact match is a different strategy and
  // is not what a bare leaf exercises). So the split is computed on the same count.
  const split = { ancestor: 0, self: 0, namesake: 0, ambiguous: 0, absent: 0, noTarget: 0, noDeclaringType: 0 }
  const selfExamples: string[] = []
  const namesakeExamples: string[] = []
  const ancestorExamples: string[] = []
  for (const e of rawEdges) {
    if (e.target.length === 0) {
      split.noTarget++
      continue
    }
    if (e.declaringType.length === 0) {
      split.noDeclaringType++
      continue
    }
    const owners = declarationsOf.get(e.target)
    if (!owners || owners.size === 0) {
      split.absent++
      continue
    }
    const sourceOwner = ownerOf(e.source)
    // The declaring ancestor is compared on its LEAF too: the analyzer stores the ancestry it read
    // from the supertype clause, which can be a dotted FQN while the declaration's ownerName is the
    // bare type name.
    const ancestorLeaf = e.declaringType.includes(".")
      ? e.declaringType.slice(e.declaringType.lastIndexOf(".") + 1)
      : e.declaringType

    // ── THE GATE'S OWN-FILE TIE-BREAK, verbatim (`incoming-rule.ts:2352`) ─────────────────────────
    // "if the row's own file declares the target, production binds it — the project's OTHER
    // declarations do not make it ambiguous". So the binding is a declaration IN THE EDGE'S OWN FILE,
    // and WHICH one is the whole question: the ancestor's (the override claim verifies) or the
    // overriding member's (a self-loop the gate calls resolved).
    const ownFileDeclares = declarationSites.get(e.target)?.has(e.file) === true
    if (!ownFileDeclares && owners.size > 1) {
      split.ambiguous++
      continue
    }
    const bindingIsAncestor = ownFileDeclares
      ? (declaredInFileByOwner.get(`${e.file}\u0000${e.target}`)?.has(ancestorLeaf) ?? false)
      : owners.size === 1 && [...owners][0] === ancestorLeaf
    if (bindingIsAncestor) {
      split.ancestor++
      if (ancestorExamples.length < 8) ancestorExamples.push(`${e.source} -> ${e.target} [ancestor ${ancestorLeaf} declared ${ownFileDeclares ? "IN FILE" : "in project"}] ${path.relative(repoDir, e.file)}`)
      continue
    }
    // NOT THE ANCESTOR — so the leaf bound to something that does not make the claim true. Named
    // precisely rather than lumped: the source owner (a self-loop) vs a third type (a namesake).
    const only = ownFileDeclares ? [...(declaredInFileByOwner.get(`${e.file}\u0000${e.target}`) ?? [])].join("|") : [...owners][0]
    if (only === sourceOwner || only.split("|").includes(sourceOwner)) {
      split.self++
      if (selfExamples.length < 8) selfExamples.push(`SELF-LOOP ${e.source} -> ${e.target} [owner ${only}, ancestor ${ancestorLeaf}] ${path.relative(repoDir, e.file)}`)
    } else {
      split.namesake++
      if (namesakeExamples.length < 8) namesakeExamples.push(`NAMESAKE ${e.source} -> ${e.target} [owner ${only}, ancestor ${ancestorLeaf}] ${path.relative(repoDir, e.file)}`)
    }
  }

  const resolvedLike = split.ancestor + split.self
  console.log(
    JSON.stringify(
      {
        probe: "kotlin overrides self-resolution",
        repo: REPO,
        population: { admitted: population, measured: measured.length, parsed, failed },
        overrides: {
          edges: overrideEdges,
          // THE HEADLINE: of the edges the gate reads as RESOLVED, how many bind to the ancestor
          // that makes the claim true, and how many bind to the overriding member (self-loop).
          resolvedLike,
          ancestor: split.ancestor,
          self: split.self,
          namesake: split.namesake,
          ambiguous: split.ambiguous,
          absent: split.absent,
          noTarget: split.noTarget,
          noDeclaringType: split.noDeclaringType,
          ancestorShare: resolvedLike > 0 ? +(split.ancestor / resolvedLike).toFixed(4) : null,
        },
        ancestorExamples,
        selfExamples,
        namesakeExamples,
        note:
          "ancestor = the leaf's unique declaration is owned by metadata.declaringType (the override claim verifies). " +
          "self = the leaf's unique declaration is owned by the edge's own source owner, OR by a third type — the gate " +
          "resolves it and it verifies NOTHING about the ancestor. A 100% gate rate with a low ancestorShare is a " +
          "self-resolved column, not verified overrides.",
      },
      null,
      2,
    ),
  )
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})

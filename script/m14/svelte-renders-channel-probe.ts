#!/usr/bin/env bun
/**
 * svelte-renders-channel-probe.ts — PRICE THE `renders` AMBIGUITY BEFORE BUILDING ANYTHING.
 *
 * ## THE QUESTION
 *
 * `renders` is this lane's worst row: 11,512 edges, 481 resolved, **832 ambiguous by declaration**
 * (329 by kind), 9,256 unresolved. The lead's brief calls it "the worst renders ratio in the wave"
 * and asks the only question that matters: *is the analyzer binding component usage to the wrong
 * thing, or is the ambiguity real and needs a receiver/component channel?*
 *
 * The `--repo=svelte` arm is blunter still: 1,020 edges, 76 resolved, 826 ambiguous. And the
 * ambiguity is not diffuse — it is concentrated in names like `Child` (139 declarations), `Widget`
 * (74), `Component` (75), `Nested` (100). Those are the names svelte's OWN TEST SUITE gives its
 * fixture components: `find . -name Child.svelte` returns exactly 139 files, every one under
 * `tests/`. So the name model is doing exactly what it was built to do — 139 declarations of
 * `Child` IS ambiguous by name — and the question becomes whether the SOURCE carries a
 * discriminating fact the analyzer is not publishing.
 *
 * It does: `import Child from './Child.svelte'` binds `Child` to a FILE. That is the receiver /
 * component channel, and it is already in the payload as `ImportInfo[]`.
 *
 * ## WHAT THIS PROBE MEASURES (and what it refuses to claim)
 *
 * For every `renders` edge whose target is ambiguous by name, it asks: does THIS FILE import that
 * target name from a relative `.svelte` specifier that RESOLVES TO A FILE IN THE PROJECT? That is
 * the population a file-identity channel could address. It reports:
 *
 *   · claimable      — ambiguous renders edges whose file imports the target from a resolvable
 *                      relative `.svelte` specifier. THE ONLY number that justifies building it.
 *   · alreadyFile    — edges whose import resolved but whose target file declares the symbol the
 *                      project key space indexes under that file (nothing to do).
 *   · noBinding      — ambiguous renders edges with no import binding for the name at all (a
 *                      template-local, a global, a dotted namespace, or a plain miss).
 *   · notSvelteSpec  — the name IS imported but from a non-`.svelte` / non-relative specifier.
 *
 * THE GROOVY PRECEDENT THIS EXISTS TO AVOID. Groovy's receiver channel looked enormous and was
 * 1 claimable of 804. The channel must be priced on the PROOF CASE first, and the number that
 * decides it is `claimable`, not the size of the symptom.
 *
 * ## POPULATION
 *
 * Bounded and declared: `--repo=<name>` (whole named repo) or `--sample=N`. The whole admitted set
 * is 6,147 files; this probe is run per-repo to stay inside the box's memory budget.
 *
 * Usage:
 *   BB_CORPUS_ROOT=<root> bun run script/m14/svelte-renders-channel-probe.ts --repo=svelte
 *   BB_CORPUS_ROOT=<root> bun run script/m14/svelte-renders-channel-probe.ts --sample=400
 */
import { readFileSync, existsSync, readdirSync, statSync, realpathSync } from "node:fs"
import * as path from "node:path"

const ROOT = path.resolve((import.meta as any).dirname ?? path.dirname(process.argv[1] ?? "."), "..", "..")
const CORPUS = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
const SIZE_CAP = 1024 * 1024
const EXT = "svelte"

const argv = process.argv.slice(2)
const arg = (n: string): string | undefined => {
  const i = argv.indexOf(n)
  if (i >= 0) return argv[i]!.includes("=") ? argv[i]!.split("=").slice(1).join("=") : argv[i + 1]
  const eq = argv.find((a) => a.startsWith(n + "="))
  return eq ? eq.slice(n.length + 1) : undefined
}
const REPO = arg("--repo")
const SAMPLE = Number(arg("--sample") ?? 0)

// ── population: the gate's own rule (git-tracked *.svelte, 1 MiB cap) ──────────────────────────
function gitTracked(dir: string): string[] {
  const BunAny: any = (globalThis as any).Bun
  if (!BunAny?.spawnSync) return []
  const r = BunAny.spawnSync(["git", "-C", dir, "ls-files", "-z", "--", "*." + EXT], { stdout: "pipe", stderr: "pipe" })
  if (r.exitCode !== 0 || !r.stdout) return []
  return new TextDecoder().decode(r.stdout).split("\0").filter((x: string) => x.length > 0)
}

const repos: Array<{ name: string; dir: string }> = []
for (const e of readdirSync(CORPUS, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
  const p = path.join(CORPUS, e.name)
  let isDir = false
  try {
    const ls = statSync(p)
    isDir = ls.isDirectory()
  } catch {
    continue
  }
  if (!isDir) continue
  if (REPO && e.name !== REPO) continue
  repos.push({ name: e.name, dir: p })
}

interface Adm { rel: string; abs: string; repo: string; repoDir: string }
const admitted: Adm[] = []
for (const repo of repos) {
  for (const rel of gitTracked(repo.dir)) {
    const abs = path.join(repo.dir, rel)
    let size: number
    try {
      size = statSync(abs).size
    } catch {
      continue
    }
    if (size > SIZE_CAP) continue
    admitted.push({ rel: repo.name + "/" + rel, abs, repo: repo.name, repoDir: repo.dir })
  }
}
admitted.sort((a, b) => a.rel.localeCompare(b.rel))
const whole = admitted.length
const files = SAMPLE > 0 ? admitted.slice(0, SAMPLE) : admitted
if (admitted.length === 0) {
  console.error(`CONTROL FAILURE — population 0 admitted from ${CORPUS}${REPO ? ` repo=${REPO}` : ""}. A zero over nothing is not a measurement.`)
  process.exit(5)
}

// ── the production path ───────────────────────────────────────────────────────────────────────
const { parseFile } = await import("../../src/ast/pool-worker")
const RT = (await import("../../src/ast/types")) as any

interface Row {
  edges: number
  resolved: number
  ambDecl: number
}
const out = {
  population: { corpus: CORPUS, repo: REPO ?? null, sample: SAMPLE || "all", admitted: whole, measured: files.length, bounded: whole !== files.length },
  renders: { edges: 0, resolved: 0, ambDecl: 0, unresolved: 0 },
  /**
   * ★ THE FABRICATION TEST — the lead's decisive question, and the one that turns a ratio into a
   * defect class. A `renders` target is a COMPONENT by the relation's own contract. If a LOWERCASE
   * target is being published, either (a) it is markup that should have been filtered and the row is
   * a FABRICATION, or (b) it is a legal Svelte dynamic/snippet/namespace form whose leaf happens to
   * be lowercase. The two are separated by measuring the TARGET'S SPELLING SHAPE, which is a fact in
   * the source, not an opinion:
   *   · capitalized   — `Child`, `Card.Root`, `svelte:self` — a component reference by spelling.
   *   · lowercase     — `div`, `button`, `c-item` — markup-shaped; needs its own explanation.
   */
  targetShape: {
    capitalized: 0,
    lowercase: 0,
    /** lowercase targets that ARE in HTML_BUILTIN_TAGS/SVELTE_BUILTIN (would be a fabrication) */
    lowercaseBuiltin: 0,
    /** lowercase targets that are declared as the SFC component symbol of some file (legal) */
    lowercaseButComponent: 0,
    lowercaseOther: 0,
    lowercaseSamples: [] as Array<{ target: string; file: string; declarations: number }>,
    capitalizedSamples: [] as Array<{ target: string; file: string }>,
  },
  /** the four dispositions of an AMBIGUOUS renders edge */
  ambiguousDisposition: {
    claimable: 0, // imports the target from a RELATIVE resolvable *.svelte specifier
    claimableTargetsMissing: 0, // specifier resolves to a file, but no symbol under it in the project
    notSvelteSpec: 0, // imported, but from a bare/non-svelte specifier
    noBinding: 0, // the file imports nothing by that name
  },
  /** WHICH ImportInfo SHAPE the reader actually saw — a shape change must show up as a number */
  importShape: { sfcNamePath: 0, delegateModuleItems: 0 },
  claimableSamples: [] as Array<{ file: string; target: string; spec: string; resolvedFile: string; declarations: number }>,
  /** how many DISTINCT target names the claimable rows name, and their declaration counts */
  claimableByTarget: {} as Record<string, { rows: number; declarations: number }>,
  controls: [] as Array<{ name: string; ok: boolean; detail: string }>,
}

// THE BUILTIN VOCABULARIES READ FROM THE ANALYZER ITSELF, not retyped here — a probe that carried
// its own copy of `HTML_BUILTIN_TAGS` could disagree with the thing it is auditing.
const HTML_BUILTIN: Set<string> = (() => {
  try {
    const src = readFileSync(path.join(ROOT, "src/ast/real-svelte-analyzer.ts"), "utf8")
    const block = src.slice(src.indexOf("const HTML_BUILTIN_TAGS"), src.indexOf("const SVELTE_BUILTIN_TAGS"))
    const out = new Set<string>()
    for (const m of block.matchAll(/"([a-z0-9-]+)"/g)) out.add(m[1]!)
    return out
  } catch {
    return new Set<string>()
  }
})()
const SVELTE_BUILTIN: Set<string> = (() => {
  try {
    const src = readFileSync(path.join(ROOT, "src/ast/real-svelte-analyzer.ts"), "utf8")
    const start = src.indexOf("const SVELTE_BUILTIN_TAGS")
    const block = src.slice(start, src.indexOf("const SVELTE_MEMBER_READ_DIRECTIVES"))
    const out = new Set<string>()
    for (const m of block.matchAll(/"([a-z0-9:-]+)"/g)) out.add(m[1]!)
    return out
  } catch {
    return new Set<string>()
  }
})()

// project declaration counts (name -> number of declarations across the measured population)
const declCount = new Map<string, number>()
const declByFile = new Map<string, Set<string>>()
const parsedResults: Array<{ file: Adm; r: any }> = []

for (const f of files) {
  let r: any
  try {
    r = await parseFile(f.abs, f.rel, { projectRoot: path.dirname(path.dirname(f.abs)) } as any)
  } catch (e: any) {
    parsedResults.push({ file: f, r: null })
    continue
  }
  parsedResults.push({ file: f, r })
  if (!r) continue
  const names = new Set<string>()
  for (const s of r.symbols ?? []) {
    const n = String(s?.name ?? "")
    if (!n) continue
    declCount.set(n, (declCount.get(n) ?? 0) + 1)
    names.add(n)
  }
  declByFile.set(f.rel, names)
}

// second pass: classify ambiguous renders edges against the file's OWN imports
for (const { file, r } of parsedResults) {
  if (!r) continue
  // the file's import bindings: LOCAL NAME -> module specifier.
  //
  // ★ THE PROBE'S OWN FIRST DEFECT, RECORDED RATHER THAN QUIETLY FIXED. The first version read
  // `imp.module` and `imp.items` — the JS/TS DELEGATE's ImportInfo shape. The SFC analyzer's own
  // `imports[]` payload uses `{ name, path, type, isExternal, line }`, so every lookup returned
  // undefined and the probe reported `noBinding: 842` — a complete-looking disposition for every
  // ambiguous edge, which is exactly the hollow answer this programme keeps paying for. The
  // population control could not see it (it passed 4/4) because "no binding" is a LEGAL outcome.
  // Measured on `component-slot-named-scope/main.svelte`, whose source carries
  // `import Child from './Child.svelte'`: the SFC payload publishes `{name:"Child", path:"./Child.svelte"}`.
  // So the reader accepts BOTH spellings and COUNTS which shape it saw, so a future shape change
  // shows up as a number instead of as a silent 100% "no binding".
  const bindings = new Map<string, string>()
  for (const imp of r.imports ?? []) {
    const local = String(imp?.name ?? "").trim()
    const mod = String(imp?.path ?? imp?.module ?? "").trim()
    if (!local || !mod) continue
    if (!bindings.has(local)) bindings.set(local, mod)
    if (String(imp?.path ?? "") !== "") out.importShape.sfcNamePath++
    else out.importShape.delegateModuleItems++
    const alias = typeof imp?.alias === "string" ? imp.alias.trim() : ""
    if (alias && !bindings.has(alias)) bindings.set(alias, mod)
    for (const raw of Array.isArray(imp?.items) ? imp.items : []) {
      let it = String(raw).trim()
      if (!it) continue
      const asIdx = it.indexOf(" as ")
      if (asIdx >= 0) it = it.slice(asIdx + 4).trim()
      if (!it || it.startsWith("*")) continue
      if (!bindings.has(it)) bindings.set(it, mod)
    }
  }
  for (const rel of r.relationships ?? []) {
    if (String(rel?.type) !== "renders") continue
    out.renders.edges++
    const tgt = String(rel?.target ?? "")

    // ── THE FABRICATION TEST, on every renders edge regardless of resolution ──────────────────
    // A component reference is CAPITALIZED by Svelte's own compile rule (a lowercase tag is markup).
    // So the spelling alone decides the class; what needs explaining is any lowercase target.
    {
      const head = tgt.includes(".") ? tgt.slice(0, tgt.indexOf(".")) : tgt
      const first = head.replace(/^svelte:/, "")[0] ?? ""
      const isCapital = first !== "" && first === first.toUpperCase() && first !== first.toLowerCase()
      if (isCapital) {
        out.targetShape.capitalized++
        if (out.targetShape.capitalizedSamples.length < 8) out.targetShape.capitalizedSamples.push({ target: tgt, file: file.rel })
      } else {
        out.targetShape.lowercase++
        const isBuiltin = HTML_BUILTIN.has(head) || SVELTE_BUILTIN.has(head) || HTML_BUILTIN.has(tgt) || SVELTE_BUILTIN.has(tgt)
        if (isBuiltin) out.targetShape.lowercaseBuiltin++
        else if ((declCount.get(tgt) ?? 0) > 0) out.targetShape.lowercaseButComponent++
        else out.targetShape.lowercaseOther++
        if (out.targetShape.lowercaseSamples.length < 12) {
          out.targetShape.lowercaseSamples.push({ target: tgt, file: file.rel, declarations: declCount.get(tgt) ?? 0 })
        }
      }
    }

    const n = declCount.get(tgt) ?? 0
    if (n === 1) {
      out.renders.resolved++
      continue
    }
    if (n === 0) {
      out.renders.unresolved++
      continue
    }
    out.renders.ambDecl++
    // AMBIGUOUS BY NAME. Does the source carry a discriminating fact?
    const spec = bindings.get(tgt)
    if (spec === undefined) {
      out.ambiguousDisposition.noBinding++
      continue
    }
    if (!(spec.startsWith("./") || spec.startsWith("../")) || !spec.endsWith(".svelte")) {
      out.ambiguousDisposition.notSvelteSpec++
      continue
    }
    const absTarget = path.resolve(path.dirname(file.abs), spec)
    let isFile = false
    try {
      isFile = statSync(absTarget).isFile()
    } catch {
      isFile = false
    }
    if (!isFile) {
      out.ambiguousDisposition.notSvelteSpec++
      continue
    }
    // THE PROOF CASE: the file exists. Is the component symbol indexed under it?
    // THE PROJECT-RELATIVE SPELLING THE KEY SPACE USES IS `<repoName>/<path inside the checkout>` —
    // the same spelling `file.rel` carries. The probe's FIRST version resolved against
    // `dirname(dirname(file.abs))`, which for a deep sample is just the parent's parent and never
    // the checkout root, so every target read "missing" (690 of them). That is the same class of
    // defect as the import-shape bug above and is recorded for the same reason: a wrong path
    // produces a CONFIDENT wrong number and no control can see it, because "missing" is legal.
    let relTarget = ""
    try {
      relTarget = file.repo + "/" + path.relative(file.repoDir, absTarget).split(path.sep).join("/")
    } catch {
      relTarget = ""
    }
    const targetSyms = declByFile.get(relTarget)
    if (!targetSyms || targetSyms.size === 0) {
      out.ambiguousDisposition.claimableTargetsMissing++
      continue
    }
    out.ambiguousDisposition.claimable++
    const bucket = (out.claimableByTarget[tgt] ??= { rows: 0, declarations: n })
    bucket.rows++
    if (out.claimableSamples.length < 12) {
      out.claimableSamples.push({ file: file.rel, target: tgt, spec, resolvedFile: relTarget, declarations: n })
    }
  }
}

// ── CONTROLS. A probe that cannot fail is not a measurement. ───────────────────────────────────
{
  // (1) the population is non-empty and equals what the caller asked for
  out.controls.push({ name: "population non-empty", ok: files.length > 0, detail: `${files.length} measured of ${whole} admitted` })
  // (2) a KNOWN-ambiguous name must be found ambiguous by the count model (proves declCount works)
  const childCount = declCount.get("Child") ?? 0
  out.controls.push({
    name: "the count model sees a known collision (Child)",
    ok: childCount >= 2 || REPO !== "svelte",
    detail: `Child has ${childCount} declaration(s) in this population`,
  })
  // (3) the renders row is non-empty and its buckets partition it
  const sum = out.renders.resolved + out.renders.ambDecl + out.renders.unresolved
  out.controls.push({ name: "renders buckets partition the row", ok: sum === out.renders.edges, detail: `${sum} === ${out.renders.edges}` })
  // (4) THE DETECTOR CAN FIRE: at least one ambiguous edge must be classified into SOME branch
  const dispoSum =
    out.ambiguousDisposition.claimable +
    out.ambiguousDisposition.claimableTargetsMissing +
    out.ambiguousDisposition.notSvelteSpec +
    out.ambiguousDisposition.noBinding
  out.controls.push({ name: "every ambiguous edge got a disposition", ok: dispoSum === out.renders.ambDecl, detail: `${dispoSum} === ${out.renders.ambDecl}` })
  // (5) the builtin vocabularies loaded from the analyzer — an empty set would make every lowercase
  //     target read "other", which is the same silent-zero trap in a different place
  out.controls.push({
    name: "builtin vocabularies read from the analyzer",
    ok: HTML_BUILTIN.size > 20 && SVELTE_BUILTIN.size > 5,
    detail: `HTML_BUILTIN ${HTML_BUILTIN.size} · SVELTE_BUILTIN ${SVELTE_BUILTIN.size}`,
  })
  // (6) the target-shape split is exhaustive over the row
  const shapeSum = out.targetShape.capitalized + out.targetShape.lowercase
  out.controls.push({ name: "target-shape split covers every renders edge", ok: shapeSum === out.renders.edges, detail: `${shapeSum} === ${out.renders.edges}` })
  const lowSum = out.targetShape.lowercaseBuiltin + out.targetShape.lowercaseButComponent + out.targetShape.lowercaseOther
  out.controls.push({ name: "lowercase split is exhaustive", ok: lowSum === out.targetShape.lowercase, detail: `${lowSum} === ${out.targetShape.lowercase}` })
  // (7) THE IMPORT READER SAW A SHAPE. A reader that understood no import is the hollow 842 again.
  out.controls.push({
    name: "the import reader understood the SFC payload shape",
    ok: out.importShape.sfcNamePath + out.importShape.delegateModuleItems > 0,
    detail: `sfc(name/path) ${out.importShape.sfcNamePath} · delegate(module/items) ${out.importShape.delegateModuleItems}`,
  })
  const broken = out.controls.filter((c) => !c.ok)
  if (broken.length) {
    console.error("CONTROL FAILURE — THE PROBE IS BROKEN, ITS NUMBERS MEAN NOTHING:")
    for (const b of broken) console.error(`  ${b.name}: ${b.detail}`)
    process.exit(5)
  }
}

console.log(JSON.stringify(out, null, 2))

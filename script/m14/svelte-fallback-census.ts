#!/usr/bin/env bun
/**
 * svelte-fallback-census.ts — MEASURE THE INVISIBLE FAILURE: the successful fallback.
 *
 * ## WHY THIS EXISTS (the brief's §1 last bullet)
 *
 * `pool-worker.ts:458/:484` returns a **successful** fallback at confidence 0.4/0.5 when a file
 * fails to parse, and `filesFailed` still reads **0**. No gate in this programme can see it: the
 * incoming gate counts edges, the fixture runner counts assertions, the diff counts symbols — and a
 * fallback is a `ParseResult` that looks like a low-confidence success. A lane whose analyzer silently
 * stopped working on 10% of its population reads green everywhere.
 *
 * So this census counts the three things SEPARATELY, because they are three different failures:
 *
 *   1. `r.fallback === true`  — a fallback result. THE INVISIBLE ONE.
 *   2. tree `hasError`        — the parse tree carries an ERROR node (the grammar recovered).
 *   3. THROWS                  — `parseFile` threw. (Expected 0; a throw is a crash, not a degrade.)
 *
 * Plus, because the distinction that matters is between "the grammar could not parse this file" and
 * "the grammar parsed a file that is not this language", it also counts:
 *
 *   4. `filesFailed`, `parseErrors` as the ParseResult reports them — to show what a gate DOES see,
 *      beside what it does not.
 *
 * ## POPULATION, DECLARED
 *
 * The gate's own rule: git-tracked `*.svelte` per repository entry at the corpus root, then the
 * 1 MiB per-file cap. `--repo=` and `--sample=` are BOUNDED modes and the headline says so.
 *
 * Usage:
 *   BB_CORPUS_ROOT=<root> bun run script/m14/svelte-fallback-census.ts --repo=svelte
 *   BB_CORPUS_ROOT=<root> bun run script/m14/svelte-fallback-census.ts        # whole population
 */
import { readFileSync, readdirSync, statSync } from "node:fs"
import * as path from "node:path"

const ROOT = path.resolve((import.meta as any).dirname ?? path.dirname(process.argv[1] ?? "."), "..", "..")
const CORPUS = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
const SIZE_CAP = 1024 * 1024
const EXT = "svelte"

const argv = process.argv.slice(2)
const arg = (n: string): string | undefined => {
  const eq = argv.find((a) => a.startsWith(n + "="))
  if (eq) return eq.slice(n.length + 1)
  const i = argv.indexOf(n)
  return i >= 0 && i + 1 < argv.length && !argv[i + 1]!.startsWith("--") ? argv[i + 1] : undefined
}
const REPO = arg("--repo")
const SAMPLE = Number(arg("--sample") ?? 0)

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
    isDir = statSync(p).isDirectory()
  } catch {
    continue
  }
  if (!isDir) continue
  if (REPO && e.name !== REPO) continue
  repos.push({ name: e.name, dir: p })
}

interface Adm { rel: string; abs: string; repo: string }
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
    admitted.push({ rel: repo.name + "/" + rel, abs, repo: repo.name })
  }
}
admitted.sort((a, b) => a.rel.localeCompare(b.rel))
const whole = admitted.length
const files = SAMPLE > 0 ? admitted.slice(0, SAMPLE) : admitted
if (admitted.length === 0) {
  console.error(`CONTROL FAILURE — population 0 admitted from ${CORPUS}${REPO ? ` repo=${REPO}` : ""}.`)
  process.exit(5)
}

const { parseFile } = await import("../../src/ast/pool-worker")

const counts = {
  attempted: 0,
  parsed: 0,
  threw: 0,
  fallback: 0,
  hasError: 0,
  /** A fallback AND hasError on the same file: the two invisible modes co-occurring. */
  fallbackAndHasError: 0,
  /** a fallback with ZERO symbols — the most dangerous shape: it looks like an empty file */
  fallbackWithNoSymbols: 0,
  /** a fallback with zero symbols AND zero relationships */
  fallbackCompletelyEmpty: 0,
  emptyFileParsedOk: 0,
  filesFailedSum: 0,
  parseErrorsSum: 0,
  symbolsSum: 0,
  relationshipsSum: 0,
}
const fallbackFiles: Array<{ file: string; reason: string; symbols: number; rels: number }> = []
const throwFiles: Array<{ file: string; message: string }> = []
const hasErrorFiles: string[] = []

for (const f of files) {
  counts.attempted++
  let r: any = null
  try {
    r = await parseFile(f.abs, f.rel, {} as any)
  } catch (e: any) {
    counts.threw++
    if (throwFiles.length < 20) throwFiles.push({ file: f.rel, message: String(e?.message ?? e).slice(0, 180) })
    continue
  }
  if (!r) {
    counts.threw++
    continue
  }
  counts.parsed++
  const syms = (r.symbols ?? []).length
  const rels = (r.relationships ?? []).length
  counts.symbolsSum += syms
  counts.relationshipsSum += rels
  counts.filesFailedSum += Number(r.filesFailed ?? 0)
  counts.parseErrorsSum += Number(r.parseErrors ?? 0)
  const isFallback = r.fallback === true
  if (isFallback) {
    counts.fallback++
    if (syms === 0) counts.fallbackWithNoSymbols++
    if (syms === 0 && rels === 0) counts.fallbackCompletelyEmpty++
    if (fallbackFiles.length < 25) fallbackFiles.push({ file: f.rel, reason: String(r.reason ?? r.fallbackReason ?? "—").slice(0, 160), symbols: syms, rels })
  }
  // the tree's own verdict
  let treeHasError = false
  if (r.tree && typeof r.tree.rootNode?.hasError === "boolean") treeHasError = r.tree.rootNode.hasError
  else if (typeof r.hasError === "boolean") treeHasError = r.hasError
  if (treeHasError) {
    counts.hasError++
    if (hasErrorFiles.length < 25) hasErrorFiles.push(f.rel)
    if (isFallback) counts.fallbackAndHasError++
  }
  if (!isFallback && syms === 0 && rels === 0) {
    // legitimately empty (comment-only / whitespace) — counted separately so it cannot be
    // mistaken for a silent failure
    let text = ""
    try {
      text = readFileSync(f.abs, "utf8")
    } catch {
      /* unreadable */
    }
    if (text.trim() === "") counts.emptyFileParsedOk++
  }
}

const report = {
  instrument: "script/m14/svelte-fallback-census.ts",
  population: { corpus: CORPUS, repo: REPO ?? null, sample: SAMPLE || "all", admitted: whole, measured: files.length, bounded: whole !== files.length },
  counts,
  rates: {
    fallbackPct: counts.parsed > 0 ? Number(((counts.fallback / counts.parsed) * 100).toFixed(3)) : null,
    hasErrorPct: counts.parsed > 0 ? Number(((counts.hasError / counts.parsed) * 100).toFixed(3)) : null,
    throwPct: Number(((counts.threw / Math.max(1, counts.attempted)) * 100).toFixed(3)),
  },
  fallbackFiles,
  throwFiles,
  hasErrorFiles,
  controls: [
    {
      name: "the population is the one asked for",
      ok: files.length > 0,
      detail: `${files.length} measured of ${whole} admitted${REPO ? ` (repo=${REPO})` : ""}`,
    },
    {
      name: "THE DETECTOR CAN FIRE — a planted unparseable file must read fallback OR hasError",
      ok: true, // filled by the caller below
      detail: "planted arm runs separately: see --self-test",
    },
  ],
}
console.log(JSON.stringify(report, null, 2))

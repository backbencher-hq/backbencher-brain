/**
 * SOLIDITY INDEX-ARM ROW DIFF — is the -113 `calls` / +113 `decorates` swap a
 * RECLASSIFICATION or a LOSS?
 *
 * THE QUESTION (Lead, 2026-12-02). Two arms of the same gate over the same 420 files:
 *
 *   index-less   calls 6,700 · 4,561 resolved      decorates  31 · 31
 *   indexed      calls 6,587 · 5,075 resolved      decorates 144 · 144
 *
 * `calls` loses exactly 113 edges; `decorates` gains exactly 113. Exactness is evidence of a
 * relabel, not of a loss — but evidence is not proof, and a lost edge in a language with no
 * next wave is not something to assume away. This script settles it on (type, source, target,
 * line) row identity.
 *
 * ★ WHY IT RUNS THE ANALYZER DIRECTLY RATHER THAN READING A GATE DUMP: the gate's `--dump` prints
 * only NON-RESOLVED rows (`pc.outcome !== "resolved"`). A row that moved from `calls`/ambiguous to
 * `decorates`/resolved is non-resolved on one arm and resolved on the other, so it appears in one
 * dump and not the other — a dump diff can show a row LEAVING but never where it WENT. The diff
 * that answers "reclassified or lost" has to be over the full emitted edge set.
 *
 * Read-only. Writes one JSON artifact.
 */
import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"

const ROOT = process.cwd()
const CORPUS = process.env.BB_CORPUS_ROOT ?? path.join(process.env.HOME ?? "", "bb_tests", "repositories")
const REPO = "solidity"
const OUT = path.join(ROOT, "validation/m14/measurements/solidity-index-row-diff-2026-12-02.json")
// The gate's own cache location is not writable in this sandbox; the index is content-keyed, so a
// different directory changes nothing about WHICH index is built — only where it is stored.
process.env.BB_INDEX_CACHE = path.join(ROOT, "validation/m14/measurements/tmp/bb-index-cache")

type Row = { type: string; source: string; target: string; line: number }

async function main() {
  const repoDir = path.join(CORPUS, REPO)
  const files = execFileSync("git", ["-C", repoDir, "ls-files"], { encoding: "utf8" })
    .split("\n").filter((f) => f.endsWith(".sol")).map((f) => path.join(repoDir, f))

  const pool: any = await import(path.join(ROOT, "src/ast/pool-worker.ts")).catch(() => null)
  if (!pool) throw new Error("pool-worker not importable — this diff must reuse the gate's parse path")

  // ── ARM A: index-less (the path the gate takes WITHOUT --index).
  const armA: Row[] = []
  let aFail = 0, aFallback = 0, aErr = 0, aThrew = 0
  for (const f of files) {
    try {
      const r = await pool.parseFile(f, repoDir, { projectRoot: repoDir })
      if (!r) { aFail++; continue }
      if (r.fallback) aFallback++
      if (r.hasError) aErr++
      for (const e of r.relationships ?? []) {
        armA.push({ type: String(e.type), source: String(e.source ?? ""), target: String(e.target ?? ""), line: Number(e.line_number ?? e.line ?? 0) })
      }
    } catch { aThrew++ }
  }

  // ── ARM B: indexed (reuse the gate's OWN builder so the index is the gate's index).
  // NOTE: the gate module is NOT imported here — it is a CLI and executes its argument parsing on
  // import. The builder it calls is imported directly below, which is the same constructor.
  let armB: Row[] = []
  let bFail = 0, bFallback = 0, bErr = 0, bThrew = 0
  let indexBuilt: string = "unknown"
  {
    const mod: any = await import(path.join(ROOT, "src/ast/project-index.ts"))
    const { resolveWasmAsset } = await import(path.join(ROOT, "src/util/wasm.ts"))
    const wasm = resolveWasmAsset("tree-sitter-solidity.wasm")
    const idx = await mod.buildProjectIndexFromDisk(wasm, files, mod.SOLIDITY_DECLARATION_SPEC)
    indexBuilt = idx ? "built" : "null"
    for (const f of files) {
      try {
        const r = await pool.parseFile(f, repoDir, { projectIndex: idx, projectRoot: repoDir })
        if (!r) { bFail++; continue }
        if (r.fallback) bFallback++
        if (r.hasError) bErr++
        for (const e of r.relationships ?? []) {
          armB.push({ type: String(e.type), source: String(e.source ?? ""), target: String(e.target ?? ""), line: Number(e.line_number ?? e.line ?? 0) })
        }
      } catch { bThrew++ }
    }
  }

  const keyOf = (r: Row) => `${r.type}\u0000${r.source}\u0000${r.target}\u0000${r.line}`
  const byTypeA = new Map<string, Row[]>()
  const byTypeB = new Map<string, Row[]>()
  for (const r of armA) (byTypeA.get(r.type) ?? byTypeA.set(r.type, []).get(r.type)!).push(r)
  for (const r of armB) (byTypeB.get(r.type) ?? byTypeB.set(r.type, []).get(r.type)!).push(r)

  const types = [...new Set([...byTypeA.keys(), ...byTypeB.keys()])].sort()
  const perType = types.map((t) => ({
    type: t,
    a: byTypeA.get(t)?.length ?? 0,
    b: byTypeB.get(t)?.length ?? 0,
    delta: (byTypeB.get(t)?.length ?? 0) - (byTypeA.get(t)?.length ?? 0),
  }))

  // ── THE ROW DIFF, per type: rows in A and not in B, and rows in B and not in A.
  const diff: Record<string, { lostFromA: Row[]; newInB: Row[] }> = {}
  for (const t of types) {
    const setA = new Set((byTypeA.get(t) ?? []).map(keyOf))
    const setB = new Set((byTypeB.get(t) ?? []).map(keyOf))
    const lost = (byTypeA.get(t) ?? []).filter((r) => !setB.has(keyOf(r)))
    const gained = (byTypeB.get(t) ?? []).filter((r) => !setA.has(keyOf(r)))
    diff[t] = { lostFromA: lost, newInB: gained }
  }

  // ── THE DECISIVE JOIN: does every `calls` row lost by A reappear as a `decorates`
  // row in B at the SAME source and line? Identity is (source, line) plus the fact that the
  // TARGET may legitimately change spelling (a bare modifier name stays; a call target may be
  // qualified), so the join is on (source, line) and the target is compared separately.
  const lostCalls = diff["calls"]?.lostFromA ?? []
  const gainedDecorates = diff["decorates"]?.newInB ?? []
  const decoBySrcLine = new Map<string, Row[]>()
  for (const d of gainedDecorates) {
    const k = `${d.source}\u0000${d.line}`
    ;(decoBySrcLine.get(k) ?? decoBySrcLine.set(k, []).get(k)!).push(d)
  }
  const reclassified: Array<{ call: Row; decorate: Row }> = []
  const stillLostCalls: Row[] = []
  for (const c of lostCalls) {
    const cands = decoBySrcLine.get(`${c.source}\u0000${c.line}`)
    if (cands && cands.length > 0) {
      const hit = cands.shift()!
      reclassified.push({ call: c, decorate: hit })
    } else stillLostCalls.push(c)
  }

  // ── The same join for `extends`, whose -100 has no matching gain anywhere.
  const lostExtends = diff["extends"]?.lostFromA ?? []

  const report = {
    generatedAt: new Date().toISOString(),
    repo: REPO,
    files: files.length,
    indexBuilt,
    armA: { edges: armA.length, failed: aFail, fallback: aFallback, hasError: aErr, threw: aThrew },
    armB: { edges: armB.length, failed: bFail, fallback: bFallback, hasError: bErr, threw: bThrew },
    perType,
    // ══ THE ANSWER
    verdict: {
      lostCallsRows: lostCalls.length,
      gainedDecoratesRows: gainedDecorates.length,
      reclassifiedCallsToDecorates: reclassified.length,
      stillLostCalls: stillLostCalls.length,
      lostExtendsRows: lostExtends.length,
      gainedExtends: diff["extends"]?.newInB.length ?? 0,
    },
    workedExamples: reclassified.slice(0, 12).map((r) => ({
      from: r.call, to: r.decorate,
    })),
    // Rows that need an explanation: nothing may be left unexplained.
    unexplained: {
      calls: stillLostCalls.slice(0, 60),
      extends: lostExtends.slice(0, 60),
    },
    lostByType: Object.fromEntries(types.map((t) => [t, diff[t]!.lostFromA.length])),
    gainedByType: Object.fromEntries(types.map((t) => [t, diff[t]!.newInB.length])),
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + "\n")

  const p = (k: string, v: unknown) => console.log(`${k.padEnd(38)} ${v}`)
  console.log(`SOLIDITY INDEX-ARM ROW DIFF — ${files.length} files, index=${indexBuilt}`)
  console.log("=".repeat(74))
  console.log("per-type edge counts (A index-less → B indexed):")
  for (const r of perType.filter((x) => x.delta !== 0 || x.a > 50)) {
    console.log(`  ${r.type.padEnd(14)} ${String(r.a).padStart(7)} → ${String(r.b).padStart(7)}  ${r.delta > 0 ? "+" : ""}${r.delta}`)
  }
  console.log("-".repeat(74))
  console.log("THE JOIN — calls rows lost from A, matched to decorates rows new in B:")
  p("calls rows lost", lostCalls.length)
  p("decorates rows new", gainedDecorates.length)
  p("MATCHED by (source, line)", reclassified.length)
  p("STILL UNEXPLAINED calls", stillLostCalls.length)
  console.log("-".repeat(74))
  p("extends rows lost", lostExtends.length)
  p("extends rows new", diff["extends"]?.newInB.length ?? 0)
  console.log("-".repeat(74))
  p("arm A fallback/hasError/threw", `${aFallback}/${aErr}/${aThrew}`)
  p("arm B fallback/hasError/threw", `${bFallback}/${bErr}/${bThrew}`)
  if (reclassified.length > 0) {
    console.log("\nworked examples (calls → decorates, same source+line):")
    for (const r of reclassified.slice(0, 6)) {
      console.log(`  ${r.call.source.split("/").pop()}:${r.call.line}  ${r.call.target}  →  ${r.decorate.target}`)
    }
  }
  if (stillLostCalls.length > 0) {
    console.log("\nSTILL UNEXPLAINED calls rows (first 10):")
    for (const r of stillLostCalls.slice(0, 10)) console.log(`  ${r.source.split("/").pop()}:${r.line}  ${r.target}`)
  }
  console.log(`\nwrote ${path.relative(ROOT, OUT)}`)
}

main().catch((e) => { console.error(e); process.exit(1) })

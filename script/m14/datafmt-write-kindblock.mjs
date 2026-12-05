#!/usr/bin/env node
/**
 * Write a lane's clause-6 `__byKind` block into its declaration from a MEASURED gate log.
 *
 * THE DISCIPLINE THIS ENFORCES. Counts are read from `script/m14/kind-block.mjs`'s parse of TABLE 1
 * on the given log -- never typed by hand, and never carried forward from an earlier run. Every
 * kind that measured ZERO must arrive with an explicit ruling from the caller (`--zero kind=produced`
 * or `--zero kind=notExpressible`), because the tool refuses to guess which zero it is.
 *
 * REFUSES when: the log is missing, kind-block refuses it (no population line, degraded>0, parse
 * failures), a kind is left undecided, or a zero is ruled notExpressible while the grammar carries a
 * candidate node for it (the same test the gate's refuter applies -- so the write cannot plant a
 * claim the gate will refuse).
 *
 * Usage:
 *   node script/m14/datafmt-write-kindblock.mjs <lang> <log> <reasonsJson> [--dry-run]
 * where reasonsJson is { "<kind>": { "verdict": "produced"|"notExpressible", "reason": "...", "wouldFail": "..." }, ... }
 * for every measured-zero kind.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs"
import { execFileSync } from "node:child_process"

const argv = process.argv.slice(2)
const DRY = argv.includes("--dry-run")
const [lang, logPath, reasonsPath] = argv.filter((a) => !a.startsWith("--"))
if (!lang || !logPath || !reasonsPath) {
  console.error("usage: datafmt-write-kindblock.mjs <lang> <log> <reasonsJson> [--dry-run]"); process.exit(2)
}
if (!existsSync(logPath)) { console.error(`REFUSED: no such log ${logPath}`); process.exit(3) }

let block
try {
  block = JSON.parse(execFileSync("node", ["script/m14/kind-block.mjs", logPath, "--json"], { encoding: "utf8" }))
} catch (e) {
  console.error(`REFUSED: kind-block.mjs refused this log:\n${e.stderr || e.message}`); process.exit(4)
}

const KINDS = ["calls","imports","extends","implements","uses","references","contains",
               "instantiates","overrides","exports","decorates","renders","mixes_in","part_of"]
const candPath = "validation/m14/measurements/datafmt-kind-vocab-2026-12-04.jsonl"
const candByLang = {}
if (existsSync(candPath)) {
  for (const line of readFileSync(candPath, "utf8").trim().split("\n")) {
    const d = JSON.parse(line); candByLang[d.lang] = d.candidateNodes
  }
}

const reasons = JSON.parse(readFileSync(reasonsPath, "utf8"))
const declPath = `validation/m14/instruments/${lang}/incoming-declaration.json`
const decl = JSON.parse(readFileSync(declPath, "utf8"))
const pop = block[KINDS[0]].population
const run = `npx tsx script/m14/incoming-gate.ts ${lang} ${decl.meta?.population?.match(/exts=([^\s]+)/)?.[1] ?? "<ext>"} 0`

const out = {}
const problems = []
for (const kind of KINDS) {
  const m = block[kind]
  if (m.count > 0) {
    out[kind] = { count: m.count, degraded: 0, population: pop, source: logPath,
      falsifier: { run, wouldFail: `TABLE 1's "${kind}" row reports a different edge count for this population` } }
    continue
  }
  const r = reasons[kind]
  if (!r || !r.verdict) { problems.push(`measured-zero kind "${kind}" has NO ruling (the tool will not guess which zero it is)`); continue }
  if (r.verdict === "notExpressible") {
    const cands = candByLang[lang]?.[kind] ?? []
    if (cands.length) { problems.push(`"${kind}" ruled notExpressible, but the grammar carries candidate node(s) ${JSON.stringify(cands.slice(0,4))} — the gate's refuter would REFUTE this`); continue }
    out[kind] = { degraded: 0, population: pop,
      expressibility: { verdict: "notExpressible", reason: r.reason, falsifier: { run, wouldFail: r.wouldFail } } }
  } else {
    out[kind] = { count: 0, degraded: 0, population: pop, source: logPath,
      expressibility: { verdict: "produced", reason: r.reason, falsifier: { run, wouldFail: r.wouldFail } },
      falsifier: { run, wouldFail: r.wouldFail } }
  }
}
if (problems.length) { console.error("REFUSED:\n  - " + problems.join("\n  - ")); process.exit(5) }

const rendered = JSON.stringify(out, null, 2).split("\n").map((l) => "    " + l).join("\n")
decl.causeRulings = decl.causeRulings ?? {}
decl.causeRulings.__byKind = out
const text = JSON.stringify(decl, null, 2)
if (DRY) { console.log(rendered); process.exit(0) }
writeFileSync(declPath, text + "\n")
console.log(`wrote ${declPath} — ${KINDS.filter((k) => out[k].count > 0).length} produced with edges, ` +
  `${KINDS.filter((k) => out[k].count === 0).length} measured zero, ` +
  `${KINDS.filter((k) => out[k].expressibility?.verdict === "notExpressible").length} notExpressible`)

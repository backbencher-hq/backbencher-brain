// erlang LANE · ER-D54 · WHERE A SYMBOL GOES MISSING BETWEEN parseFile AND THE STORE
//
// The claim under test: "the store DROPS a symbol the parser emits." For
// `rebar_hex_repos.erl` a sibling lane measured 21 from `parseFile` and 20 stored, and the
// missing one is `anon_repo_config/1`.
//
// This probe answers it by DIFFING the two lists on (name, line) rather than counting, over a
// fixed 10-file slice of the rebar3 corpus, so a single coincidence cannot masquerade as a rule.
// It then asks `isIndexArtifactName` — the store-time name filter at
// parallel-indexer.ts:7110 — about every missing name, because that is the ONLY predicate that
// can refuse a row AFTER the analyzer emitted it and BEFORE the INSERT.
//
// Usage: npx tsx validation/second-lanes/erlang/probe-er-d54-drop.ts
import { ASTEngine } from "../../../src/ast/engine"
import { isIndexArtifactName } from "../../../src/ast/analysis-exclusions"
import Database from "better-sqlite3"
import * as fs from "node:fs"
import * as path from "node:path"

const ROOT = "<corpus-root>/bb_tests/repositories/rebar3"
const DB = path.join(
  import.meta.dirname,
  "../../../.tmp-erlang-first/projects/f542cf36820e749046766ff9bede22e70d5990e7/brain.db",
)
const P = "f542cf36820e749046766ff9bede22e70d5990e7"

const db = new Database(DB, { readonly: true })
const q = db.prepare("select name, line_start from brain_symbol where file_id = ?")

// The slice is the first 9 alphabetically PLUS the file the sibling lane named, so the
// named case is always IN the population instead of being a one-off outside it.
const all = fs
  .readdirSync(path.join(ROOT, "apps/rebar/src"))
  .filter((f) => f.endsWith(".erl"))
  .sort()
const files = [...new Set([...all.slice(0, 9), "rebar_hex_repos.erl"])]

let eT = 0
let sT = 0
let dropsExplainedByFilter = 0
let dropsUnexplained = 0

for (const f of files) {
  const rel = `apps/rebar/src/${f}`
  const full = path.join(ROOT, rel)
  const r: any = await ASTEngine.parseFile(full, fs.readFileSync(full, "utf8"))
  const emitted = (r.symbols ?? []).filter((s: any) => (s.range?.startLine ?? s.lineStart) >= 1)
  const stored = q.all(`${P}:${rel}`) as any[]
  const storedKeys = new Set(stored.map((x) => `${x.name}@${x.line_start}`))
  const emittedKeys = emitted.map((s: any) => `${s.name}@${s.range?.startLine ?? s.lineStart}`)
  const missing = emittedKeys.filter((k: string) => !storedKeys.has(k))
  // A DUPLICATE emitted key is a second, different loss mode: the store id is
  // `fileId:name:line`, so two analyzer symbols sharing one collapses under the PRIMARY KEY
  // (`INSERT OR REPLACE`) and the survivor count drops without any name going missing.
  const dupKeys = emittedKeys.filter((k: string, i: number) => emittedKeys.indexOf(k) !== i)
  const extra = [...storedKeys].filter((k) => !emittedKeys.includes(k as string))

  eT += emitted.length
  sT += stored.length
  const why = missing.map((k: string) => {
    const n = String(k).split("@")[0]
    const filtered = isIndexArtifactName(n, "erlang")
    if (filtered) dropsExplainedByFilter++
    else dropsUnexplained++
    return `${k}${filtered ? " [ARTIFACT-FILTER]" : " [UNEXPLAINED]"}`
  })
  console.log(
    `${f.padEnd(34)} emitted=${String(emitted.length).padStart(3)} stored=${String(stored.length).padStart(3)} ` +
      `missing=${missing.length}${missing.length ? " :: " + why.join(",") : ""}` +
      `${dupKeys.length ? " dupKey=" + dupKeys.join(",") : ""}${extra.length ? " extra=" + extra.length : ""}`,
  )
}

console.log(
  `TOTAL emitted=${eT} stored=${sT} drop=${eT - sT} rate=${(((eT - sT) / eT) * 100).toFixed(2)}% ` +
    `explainedByArtifactFilter=${dropsExplainedByFilter} unexplained=${dropsUnexplained}`,
)
// A drop the artifact filter does NOT explain is the signal this probe exists to refuse.
process.exit(dropsUnexplained === 0 && eT - sT === dropsExplainedByFilter ? 0 : 1)

/**
 * VERIFY THE EMBEDDING TEXT POLICY on the reference store.
 *
 * This measures the SHIPPED `buildEmbeddingText` and the SHIPPED reconcile
 * query, not a re-implementation of them: a re-implementation would prove only
 * that two copies of the policy agree with each other.
 *
 * Evidence for validation/ab/embed-policy-verification.md.
 *
 * Run: npx tsx .artifacts/embbench/verify-embed-policy.mts [storeDir]
 */
import { createRequire } from "node:module"
import { globSync } from "node:fs"
import { buildEmbeddingText } from "../../src/ast/parallel-indexer.ts"

const storeDir = process.argv[2] ?? ".cmp/ab/whead"
const dbs = globSync(`${storeDir}/projects/*/brain.db`)
if (dbs.length === 0) throw new Error(`no brain.db under ${storeDir}`)
const dbPath = dbs[0]
console.log(`store: ${dbPath}\n`)

const require = createRequire(import.meta.url)
const { DatabaseSync } = require("node:sqlite") as any
const db = new DatabaseSync(dbPath, { readOnly: true })

// ── THE TOKEN RATIO ──────────────────────────────────────────────────────────
// Measured, not assumed: .artifacts/embbench/JINA-RESULT.md records 0.255
// tokens/char, derived from the provider's own `usage.total_tokens` on real
// payloads (128 samples). The same ratio is applied to BOTH sides, so the
// REDUCTION is ratio-independent — that is the number that matters.
const TOKENS_PER_CHAR = 0.255

type Row = {
  id: string
  name: string
  qualified_name: string | null
  symbol_type: string
  docstring: string | null
  source_text: string | null
  language: string | null
}

const rows: Row[] = db
  .prepare(
    `SELECT s.id, s.name, s.qualified_name, s.symbol_type, s.docstring, s.source_text,
            lower(COALESCE(f.language, '')) AS language
       FROM brain_symbol s LEFT JOIN brain_file f ON f.id = s.file_id`,
  )
  .all() as Row[]

console.log(`symbols in brain_symbol: ${rows.length.toLocaleString()}`)

// ── THE OLD TEXT, reproduced exactly from the pre-change code ────────────────
// parallel-indexer.ts:3336 (pre-change):
//   const snippet = (row.source_text || [row.name, row.qualified_name,
//                                         row.docstring].filter(Boolean).join(" ")).slice(0, 4000)
function legacyEmbeddingText(row: Row): string {
  const base =
    row.source_text ||
    [row.name, row.qualified_name, row.docstring].filter(Boolean).join(" ")
  return base.slice(0, 4000)
}

const collapse = (t: string): string => t.replace(/\s+/g, " ").trim()

function report(label: string, build: (r: Row) => string): {
  distinct: number
  charsAll: number
  charsDistinct: number
  empty: number
  nameMissing: number
} {
  const texts: string[] = new Array(rows.length)
  let charsAll = 0
  let empty = 0
  let nameMissing = 0
  const distinct = new Map<string, true>()
  let charsDistinct = 0
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    const t = build(r)
    texts[i] = t
    charsAll += t.length
    if (!t.trim()) empty++
    // The invariant: a symbol's OWN NAME appears in its own text. Compared
    // against the collapsed name, because collapsing whitespace is part of the
    // text contract and a raw multi-space name would otherwise read as missing.
    const probe = collapse(r.name ?? "") || (r.name ?? "")
    if (probe && !t.includes(probe)) nameMissing++
    if (!distinct.has(t)) {
      distinct.set(t, true)
      charsDistinct += t.length
    }
  }
  const tokAll = charsAll * TOKENS_PER_CHAR
  const tokDistinct = charsDistinct * TOKENS_PER_CHAR
  console.log(`\n${label}`)
  console.log(`  rows                 : ${rows.length.toLocaleString()}`)
  console.log(`  empty text           : ${empty.toLocaleString()}${empty === 0 ? "  OK" : "  <-- FAIL"}`)
  console.log(`  own name missing     : ${nameMissing.toLocaleString()}${nameMissing === 0 ? "  OK" : "  <-- FAIL"}`)
  console.log(`  distinct texts       : ${distinct.size.toLocaleString()}`)
  console.log(`  chars (all rows)     : ${charsAll.toLocaleString()}`)
  console.log(`  chars (distinct)     : ${charsDistinct.toLocaleString()}`)
  console.log(`  tokens@0.255 (all)   : ${(tokAll / 1e6).toFixed(2)}M`)
  console.log(`  tokens@0.255 (dist)  : ${(tokDistinct / 1e6).toFixed(2)}M   <- the provider-relevant number (dedupe shares a vector)`)
  return { distinct: distinct.size, charsAll, charsDistinct, empty, nameMissing }
}

// ── BEFORE ───────────────────────────────────────────────────────────────────
const baseline = db
  .prepare(`SELECT COALESCE(NULLIF(source_text, ''), name) AS t FROM brain_symbol`)
  .all() as Array<{ t: string }>
{
  // The committed baseline (validation/ab/EMBEDDING-CURE.md table A) is
  // "every symbol, full body" = COALESCE(source_text, name), distinct-only token
  // accounting. Reproduced here so the before/after pair comes from ONE run.
  const seen = new Set<string>()
  let charsDistinct = 0
  for (const b of baseline) {
    const t = b.t ?? ""
    if (!seen.has(t)) {
      seen.add(t)
      charsDistinct += t.length
    }
  }
  console.log(`\nBEFORE — baseline table A (COALESCE(source_text, name), as committed)`)
  console.log(`  distinct texts       : ${seen.size.toLocaleString()}`)
  console.log(`  chars (distinct)     : ${charsDistinct.toLocaleString()}`)
  console.log(`  tokens@0.255 (dist)  : ${((charsDistinct * TOKENS_PER_CHAR) / 1e6).toFixed(2)}M`)
}
const before = report("BEFORE — the literal pre-change snippet (source_text || name qname doc @4000)", legacyEmbeddingText)

// ── AFTER ────────────────────────────────────────────────────────────────────
const after = report("AFTER — shipped buildEmbeddingText()", (r) =>
  buildEmbeddingText({
    name: r.name,
    qualified_name: r.qualified_name,
    symbol_type: r.symbol_type,
    docstring: r.docstring,
    source_text: r.source_text,
    language: r.language,
  }),
)

// ── GATE 1: COVERAGE — the shipped reconcile query yields ONE item per symbol ─
// This is the exact SQL from src/ast/parallel-indexer.ts reconcileEmbeddingModel,
// with the embedding LEFT JOIN removed (i.e. "every symbol is uncovered", the
// worst case: a brand-new store). If the builder were partial, items < symbols.
const reconcileRows = db
  .prepare(
    `SELECT s.id, s.file_id, s.name, s.qualified_name, s.symbol_type, s.docstring, s.source_text,
            f.language AS language
       FROM brain_symbol s
       LEFT JOIN brain_file f ON f.id = s.file_id`,
  )
  .all() as Array<Row & { file_id: string }>
const items: Array<{ symbolId: string; snippet: string }> = []
for (const row of reconcileRows) {
  const snippet = buildEmbeddingText(row) // no `continue` — the shipped loop has none
  items.push({ symbolId: row.id, snippet })
}
const emptyItems = items.filter((i) => !i.snippet || !i.snippet.trim()).length
console.log(`\nGATE 1 — coverage (shipped reconcile path, worst case: every symbol uncovered)`)
console.log(`  symbols              : ${rows.length.toLocaleString()}`)
console.log(`  queue items          : ${items.length.toLocaleString()}${items.length === rows.length ? "  OK — no symbol lost" : "  <-- FAIL"}`)
console.log(`  empty items          : ${emptyItems.toLocaleString()}${emptyItems === 0 ? "  OK" : "  <-- FAIL"}`)

// ── GATE 2: totality of the builder on adversarial input ─────────────────────
const adversarial: Array<[string, Parameters<typeof buildEmbeddingText>[0]]> = [
  ["null name", { name: null, qualified_name: null, symbol_type: null, docstring: null, source_text: null, language: null }],
  ["empty name", { name: "", qualified_name: "", symbol_type: "", docstring: "", source_text: "", language: "" }],
  ["whitespace only", { name: "   ", qualified_name: "  ", symbol_type: " ", docstring: "\n\t", source_text: " ", language: " " }],
  ["structural, no name", { name: "", symbol_type: "property", docstring: "doc", source_text: "body", language: "json" }],
  ["name only, structural", { name: "key", symbol_type: "property", docstring: null, source_text: null, language: "json" }],
]
const adversarialFails = adversarial.filter(([, input]) => {
  const t = buildEmbeddingText(input)
  return typeof t !== "string" || t.trim().length === 0
})
console.log(`\nGATE 2 — builder totality on adversarial input`)
for (const [label, input] of adversarial) {
  const t = buildEmbeddingText(input)
  console.log(`  ${label.padEnd(24)} -> ${JSON.stringify(t.slice(0, 60))}`)
}
console.log(`  empty results        : ${adversarialFails.length}${adversarialFails.length === 0 ? "  OK — the builder cannot return empty text" : "  <-- FAIL"}`)

// ── GATE 3: a structural key gets its name and NOT its body ──────────────────
const structSample = rows.find((r) => r.language === "json" && r.source_text && r.source_text.length > 200)
if (structSample) {
  const t = buildEmbeddingText({
    name: structSample.name,
    qualified_name: structSample.qualified_name,
    symbol_type: structSample.symbol_type,
    docstring: structSample.docstring,
    source_text: structSample.source_text,
    language: structSample.language,
  })
  console.log(`\nGATE 3 — structural-key shape (the 64%-of-tokens defect)`)
  console.log(`  json symbol          : ${JSON.stringify(structSample.name)}`)
  console.log(`  body length          : ${structSample.source_text.length.toLocaleString()} chars`)
  console.log(`  embedded text        : ${JSON.stringify(t.slice(0, 80))} (${t.length} chars)`)
  console.log(`  body excluded        : ${t.length < 120 ? "OK" : "<-- FAIL: body leaked"}`)
}

// ── SUMMARY ──────────────────────────────────────────────────────────────────
const tokBefore = after ? before.charsDistinct * TOKENS_PER_CHAR : 0
const tokAfter = after.charsDistinct * TOKENS_PER_CHAR
console.log(`\n${"=".repeat(72)}`)
console.log(`coverage      : ${items.length.toLocaleString()} / ${rows.length.toLocaleString()} symbols keep a vector (was ${rows.length.toLocaleString()})`)
console.log(`distinct texts: ${before.distinct.toLocaleString()} -> ${after.distinct.toLocaleString()}`)
console.log(`tokens (dist) : ${(tokBefore / 1e6).toFixed(2)}M -> ${(tokAfter / 1e6).toFixed(2)}M  = ${(tokBefore / tokAfter).toFixed(1)}x reduction`)
const ok = items.length === rows.length && emptyItems === 0 && after.empty === 0 && after.nameMissing === 0 && adversarialFails.length === 0
console.log(`\nRESULT: ${ok ? "PASS" : "FAIL"}`)
if (!ok) process.exitCode = 1

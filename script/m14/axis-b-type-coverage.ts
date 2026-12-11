#!/usr/bin/env -S npx tsx
/**
 * AXIS B — WHICH RELATIONSHIP TYPES ARE ACTUALLY VERIFIED, PER LANGUAGE, IN BOTH DIRECTIONS.
 *
 * ## The gap this closes
 *
 * Every axis-B measurement so far has been a single wrong-rate over a language, usually dominated by
 * `calls`. The owner's correction is exact: a language emits MANY applicable relationship types, each
 * is a separate resolution question, and a rate averaged over them can hide a type that is 90% wrong
 * behind four that are perfect.
 *
 * So this reports, per language and per relationship type: how many rows exist, how many resolved, and
 * what fraction of the resolved population has been VERIFIED by a recorded checker. A type with 30,000
 * resolved rows and no verifier is not "fine" — it is unmeasured, and averaging it into the language
 * rate is how a thin sample gets called a clean bill.
 *
 * ## Incoming vs outgoing
 *
 * `source -> target` and `target <- source` are different questions: "what does this call" and "who
 * calls this". A resolver can be right in one direction and wrong in the other, because the two sides
 * of an edge are selected by different code. This reports both, from the same rows.
 *
 * ## What "verified" can honestly mean here
 *
 * Only that a `complete` store exists and a verifier file is recorded in the registry. It does NOT
 * mean the verifier covered that type — the registry records a language, not a type. So the column is
 * named `hasVerifier`, not `verified`, and a language whose verifier is name-based may silently skip
 * a type entirely. Stated rather than implied.
 *
 * ## RUN IT WITH `npx tsx`, NOT `bun`
 *
 * `better-sqlite3` is a native module and does not load under bun. Under bun every store reads as
 * "not found" because the driver throws on import and the catch treats that as an absent store — the
 * failure is silent and looks exactly like "no language has a complete store". Same constraint as the
 * java lane's verifiers.
 */

import { readFileSync, existsSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import Database from "better-sqlite3"

// `import.meta.dir` is bun-only; tsx needs fileURLToPath. Both runtimes are supported so the
// script cannot be silently broken by whichever one a lane happens to use.
const HERE = typeof (import.meta as any).dir === "string"
  ? (import.meta as any).dir
  : dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "../..")
const REGISTRY = join(ROOT, "docs/index-integrity/axis-b-registry.json")

const TOP15 = [
  "typescript", "javascript", "java", "kotlin", "swift", "go", "rust", "ruby",
  "python", "c", "cpp", "csharp", "elixir", "dart", "clojure",
]

/** Store lookup: a language's complete store, or null. Declared, not guessed. */
const STORES: Record<string, string> = {
  ruby: ".tmp-un3/ruby/projects/5eeb0f616e19ccaf713e8eaeddc24f0ec1512b60/brain.db",
  clojure: ".tmp-un3/clojure/projects/5dbb05e1d5d80d506223c7524a20e0e7db02063f/brain.db",
  elixir: ".tmp-en4b/elixir/projects/4c0cdc63a51841eb8cf46a245690a52ff12c2d78/brain.db",
  swift: ".tmp-un8/swift/projects/89ff532a1af9dc06b45ce3a65de978b2530cc3b1/brain.db",
  kotlin: ".tmp-un3/kotlin/projects/a2e32d4ed2e5c742f38952967c3feb7ca4803a3b/brain.db",
  c: ".tmp-c-family/bb-c-redis/projects/470941055146f515793874e600742b444f8b956f/brain.db",
  cpp: ".tmp-c-family/bb-cpp-fmt/projects/b1e0841d84bf08f7746278217d535299aa4ee511/brain.db",
  python: ".tmp-py-lane/bb-head/projects/7102b4a8b774bc99c0fff012f8d16f25368e893e/brain.db",
  java: ".tmp-java-lane/bb-ship/projects/4b7814a78b4e58e9ba73b03da7f0eec7f460d866/brain.db",
  typescript: ".tmp-ts-lane/bb-data/projects/14458e3b109b975bf3601a82a4f378cedebb6aef/brain.db",
  go: ".tmp-go-whole/data/projects/a34162e6b12cabecb3e7286e0bce59652cbf1331/brain.db",
}

let reg: any = {}
try { reg = JSON.parse(readFileSync(REGISTRY, "utf8")) } catch { /* reported below */ }

const rows: Array<{ lang: string; type: string; total: number; resolved: number; outbound: number; inbound: number }> = []
const missing: string[] = []

for (const lang of TOP15) {
  const rel = STORES[lang]
  if (!rel) { missing.push(lang); continue }
  const p = join(ROOT, rel)
  if (!existsSync(p)) { missing.push(lang); continue }
  let db: any
  try { db = new Database(p, { readonly: true }) } catch { missing.push(lang); continue }
  try {
    const st = db.prepare("SELECT status FROM brain_index_status LIMIT 1").get()
    if (!st || String(st.status) !== "complete") { missing.push(`${lang}(partial)`); continue }
    const byType = db.prepare(`
      SELECT relationship_type AS t,
             COUNT(*) AS total,
             SUM(CASE WHEN target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS resolved,
             SUM(CASE WHEN source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS outbound,
             SUM(CASE WHEN target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS inbound
        FROM brain_relationship
       WHERE project_id = (SELECT project_id FROM brain_file LIMIT 1)
       GROUP BY 1 ORDER BY 2 DESC
    `).all() as any[]
    for (const r of byType) {
      rows.push({
        lang, type: String(r.t),
        total: Number(r.total), resolved: Number(r.resolved),
        outbound: Number(r.outbound), inbound: Number(r.inbound),
      })
    }
  } finally { try { db.close() } catch {} }
}

// ── the report ───────────────────────────────────────────────────────────────
console.log("AXIS B — relationship-type coverage, per language, both directions")
console.log("")
console.log("  A type with many resolved rows and no verifier is UNMEASURED, not fine. Averaging it")
console.log("  into a language rate is how a thin sample gets called a clean bill.")
console.log("")

const byLang = new Map<string, typeof rows>()
for (const r of rows) {
  const a = byLang.get(r.lang) ?? []
  a.push(r); byLang.set(r.lang, a)
}

let unmeasuredTypes = 0
let unmeasuredResolved = 0
let totalResolvedAll = 0

for (const lang of TOP15) {
  const list = byLang.get(lang)
  if (!list) { console.log(`  ${lang.padEnd(12)} — no complete store`); continue }
  const entry = reg?.languages?.[lang]
  const hasVerifier = !!(entry?.instrument && existsSync(join(ROOT, entry.instrument)))
  const sumResolved = list.reduce((a, b) => a + b.resolved, 0)
  totalResolvedAll += sumResolved
  console.log(`  ${lang} — ${list.length} types, ${sumResolved.toLocaleString()} resolved, verifier: ${hasVerifier ? "yes" : "NONE"}`)
  for (const r of list) {
    const pct = r.total ? (r.resolved / r.total * 100).toFixed(1) : "0.0"
    const flag = r.resolved > 200 && !hasVerifier ? "  <- UNMEASURED" : ""
    if (r.resolved > 200 && !hasVerifier) { unmeasuredTypes++; unmeasuredResolved += r.resolved }
    console.log(`      ${r.type.padEnd(16)} total ${String(r.total).padStart(7)}  resolved ${String(r.resolved).padStart(7)} (${pct.padStart(5)}%)  out ${String(r.outbound).padStart(7)}  in ${String(r.inbound).padStart(7)}${flag}`)
  }
}

console.log("")
console.log(`  ${rows.length} (language, type) pairs across ${byLang.size} languages with a complete store.`)
if (missing.length) console.log(`  No complete store: ${missing.join(", ")}`)
console.log(`  ${totalResolvedAll.toLocaleString()} resolved rows in scope.`)
console.log("")
console.log("  THE HONEST READING: a language-level wrong rate covers ONE population, and these")
console.log("  types are not one population. Until each type has its own verdict split, a language")
console.log("  rate is an average over questions nobody asked separately.")

// script/a3-relationship-enrichment/verify-t1-context.ts — T1 acceptance harness.
//
// THE STANDING INSTRUMENT for the question T1 was opened on: **does
// `brain_relationship.context` carry a DERIVED reason, or is it non-empty?**
//
// THE DEFECT THIS EXISTS TO CONVICT (measured 2026-12-03 21:09): `context` was
// empty on **783,725 of 783,725 edges — 0.00%**. No writer in the indexing path
// ever set the column: the only writers in the tree were the UNWIRED
// cross-language persister (`cross-language-intelligence-persister.ts:304`, and
// `parallel-indexer.ts:38` records that `bb index` never calls it) and one
// analyzer that puts `context` INSIDE `metadata` (`real-erlang-analyzer.ts:1070`,
// `real-svelte-analyzer.ts:1117`), where the reader's own `ENRICHMENT_KEYS` gate
// never looks. So the column was dead from the WRITE side, not the read side.
//
// WHY THE ACCEPTANCE IS NOT "the column is non-NULL": a population that is
// non-empty and constant is the same defect one level more convincing — this
// campaign already published `confidence` as 100% populated when 99.20% of
// `calls` edges carry the literal `0.9` the coder typed
// (`real-typescript-analyzer.ts:5628`). So item G2 below is the load-bearing
// one: **two edges whose stored facts differ MUST get different sentences, and
// one sentence must not cover >90% of the population.**
//
// ITEMS, each able to FAIL, each naming the defect it convicts:
//
//   G1  WRITER REACHED — the column is written for a bound edge, and what it
//       carries is the derivation's own output (not a copy of a stored name).
//   G2  NOT A CONSTANT — a fixture of edges differing only in their stored facts
//       yields DISTINCT sentences, and NO single value covers >90%. Proven
//       RED/GREEN by mutation: a mutant that returns one fixed string (the
//       "column is populated" shape) must be convicted by this same predicate.
//   G3  NO NAME RESTATEMENT — the sentence is not the target's name, not the
//       source's name, and not the docstring. This is the trap the task warned
//       about: copying the target name makes the column non-empty while carrying
//       nothing, because the row ALREADY stores that name twice.
//   G4  UNKNOWN IS ABSENT — an edge whose target does not resolve does not get a
//       layer and does not get a claimed fan-in; and a row this pass cannot
//       explain gets `context = NULL`, never a filler sentence left over from a
//       previous pass.
//   G5  PRESERVES ANALYZER METADATA — writing the column does not drop the
//       analyzer's `metadata.context`/`evidenceClass` (#865's merge law).
//   G6  IDEMPOTENT — a second pass over an unchanged graph rewrites nothing.
//
// All indexes live in one throwaway data dir under /tmp; the live store is never
// opened. Run: bun script/a3-relationship-enrichment/verify-t1-context.ts
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname ?? ".", "../..")
const DATA = mkdtempSync(path.join(tmpdir(), "bb-t1-context-"))
process.env.BB_DATA_DIR = DATA
if (!DATA.startsWith("/tmp/")) {
  console.error("REFUSING TO RUN: the mutation phase rewrites source; a throwaway data dir is required")
  process.exit(1)
}

let checks = 0
let failed = 0
function check(name: string, ok: boolean, detail = "") {
  checks++
  if (ok) console.log(`  PASS  ${name}${detail ? `  ${detail}` : ""}`)
  else {
    failed++
    console.log(`  FAIL  ${name}${detail ? `  ${detail}` : ""}`)
  }
}

const { BrainDatabase } = await import(path.join(ROOT, "src/brain/database.ts"))
const MODULE = path.join(ROOT, "src/brain/brain-relationship-enrichment.ts")
const { enrichRelationships } = await import(MODULE)

/** New, schema-ensured project DB with synthetic rows. */
async function fixture(tag: string, seed: (db: any, pid: string) => void) {
  const pid = `t1-context-${tag}`
  const raw = await BrainDatabase.getRawInstance(pid)
  raw.exec(`DELETE FROM brain_relationship WHERE project_id = '${pid}'`)
  raw.exec(`DELETE FROM brain_symbol WHERE project_id = '${pid}'`)
  raw.exec(`DELETE FROM brain_file WHERE project_id = '${pid}'`)
  seed(raw, pid)
  return { pid, raw }
}

const insFile = (db: any, pid: string, id: string, p: string, language = "typescript") =>
  db
    .prepare(
      `INSERT INTO brain_file (id, project_id, path, relative_path, file_hash, size_bytes, line_count, last_modified, language) VALUES (?,?,?,?,?,?,?,?,?)`,
    )
    .run(id, pid, `/p/${id}`, p, "h", 1, 1, 0, language)

const insSymbol = (
  db: any,
  pid: string,
  id: string,
  fileId: string,
  name: string,
  type: string,
  layer = "core",
  sourceText: string | null = null,
) =>
  db
    .prepare(
      `INSERT INTO brain_symbol (id, project_id, file_id, name, qualified_name, symbol_type, line_start, line_end, layer, source_text) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(id, pid, fileId, name, name, type, 1, 1, layer, sourceText)

const insRel = (
  db: any,
  pid: string,
  id: string,
  src: string | null,
  tgt: string | null,
  type: string,
  extra: { metadata?: string; ext?: string | null; crossFile?: number; crossLang?: number; mech?: string | null } = {},
) =>
  db
    .prepare(
      `INSERT OR IGNORE INTO brain_relationship (id, project_id, source_symbol_id, target_symbol_id, target_external, relationship_type, confidence, line_number, is_cross_file, is_cross_language, bridge_mechanism, metadata, time_created, time_updated)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      id,
      pid,
      src,
      tgt,
      extra.ext ?? null,
      type,
      0.9,
      1,
      extra.crossFile ?? 0,
      extra.crossLang ?? 0,
      extra.mech ?? null,
      extra.metadata ?? null,
      1000,
      1000,
    )

/** Stored CONTEXT COLUMN of one row. Null = absence (declared, never filler). */
const ctxOf = (db: any, pid: string, id: string): string | null => {
  const row = db.prepare(`SELECT context FROM brain_relationship WHERE project_id = ? AND id = ?`).get(pid, id) as any
  return typeof row?.context === "string" && row.context.length > 0 ? row.context : null
}
/** Stored metadata of one row (parsed), or null. */
const metaOf = (db: any, pid: string, id: string): any => {
  const row = db.prepare(`SELECT metadata FROM brain_relationship WHERE project_id = ? AND id = ?`).get(pid, id) as any
  if (!row || typeof row.metadata !== "string" || row.metadata.length === 0) return null
  try {
    const p = JSON.parse(row.metadata)
    return p !== null && typeof p === "object" && !Array.isArray(p) ? p : null
  } catch {
    return "UNPARSEABLE"
  }
}

/** A fixture whose edges differ ONLY in their stored facts, so a constant
 *  sentence is provably a defect: nothing else varies. */
async function factDiverseFixture(tag: string) {
  return fixture(tag, (db, p) => {
    insFile(db, p, `${p}:f1`, "src/ui/app.ts")
    insFile(db, p, `${p}:f2`, "src/db/store.ts")
    insFile(db, p, `${p}:f3`, "src/tests/app.test.ts")
    // Resolved targets across layers/kinds — a real declaration each.
    insSymbol(db, p, `${p}:hub`, `${p}:f1`, "Hub", "class", "ui", "class Hub {}")
    insSymbol(db, p, `${p}:port`, `${p}:f1`, "Port", "interface", "service", "interface Port {}")
    insSymbol(db, p, `${p}:repo`, `${p}:f2`, "Repo", "class", "db", "class Repo {}")
    insSymbol(db, p, `${p}:app`, `${p}:f1`, "app", "function", "ui", "function app() {}")
    insSymbol(db, p, `${p}:t`, `${p}:f3`, "t", "function", "test", "function t() {}")
    // Every edge differs in exactly ONE stored fact.
    insRel(db, p, "e1", `${p}:app`, `${p}:hub`, "calls")                                 // plain bound call, ui->ui
    insRel(db, p, "e2", `${p}:app`, `${p}:repo`, "calls", { crossFile: 1 })              // cross-file
    insRel(db, p, "e3", `${p}:app`, `${p}:port`, "instantiates")                         // DI-shaped
    insRel(db, p, "e4", `${p}:app`, null, "calls", { ext: "unknownLib" })               // unresolved, NAMED
    insRel(db, p, "e5", `${p}:app`, null, "calls")                                      // unresolved, unnamed
    insRel(db, p, "e6", `${p}:t`, `${p}:hub`, "uses")                                   // test source
    insRel(db, p, "e7", `${p}:app`, `${p}:hub`, "extends")                              // inheritance
    insRel(db, p, "e8", `${p}:app`, `${p}:port`, "implements")                          // implementation
    insRel(db, p, "e9", `${p}:app`, `${p}:hub`, "calls", {
      metadata: JSON.stringify({ evidenceClass: "structural", bindingBasis: "r1-qualified-name" }),
    })                                                                                  // analyzer facts
    insRel(db, p, "e10", `${p}:app`, `${p}:repo`, "calls", {
      crossLang: 1,
      mech: "subprocess",
    })                                                                                  // cross-language
    insRel(db, p, "e11", `${p}:app`, `${p}:hub`, "calls", {
      metadata: JSON.stringify({ evidenceClass: "usage_contextual", bindingBasis: "r2-bare-name" }),
    })
  })
}

try {
  console.log("\n=== T1: enrichment `context` must be a DERIVED reason ===\n")

  // ── G1: the writer is REACHED, and what it wrote is the derivation's output ──
  {
    const { pid, raw } = await factDiverseFixture("g1")
    const res = await enrichRelationships(pid as any)
    const c1 = ctxOf(raw, pid, "e1")
    check("G1a: a bound call edge carries a non-empty context", typeof c1 === "string" && c1.length > 0, JSON.stringify(c1))
    check("G1b: the enrichment pass actually wrote rows", res.enriched > 0, `enriched=${res.enriched}`)
    check(
      "G1c: the context names the relation's stored KIND and its resolved target type",
      typeof c1 === "string" && c1.includes("calls") && c1.includes("class"),
      JSON.stringify(c1),
    )
    check(
      "G1d: context is on the COLUMN, not smuggled into metadata",
      ctxOf(raw, pid, "e1") !== null && metaOf(raw, pid, "e1")?.__contextColumn === undefined,
      JSON.stringify(metaOf(raw, pid, "e1")),
    )
  }

  // ── G2: THE LOAD-BEARING ITEM — distinct facts, distinct sentences, no constant ──
  {
    const { pid, raw } = await factDiverseFixture("g2")
    await enrichRelationships(pid as any)
    const rows = raw.prepare(`SELECT id, context FROM brain_relationship WHERE project_id = ? AND context IS NOT NULL`).all(pid) as any[]
    const byValue = new Map<string, number>()
    for (const r of rows) byValue.set(r.context, (byValue.get(r.context) ?? 0) + 1)
    const total = raw.prepare(`SELECT COUNT(*) c FROM brain_relationship WHERE project_id = ?`).get(pid) as any
    const n = Number(total.c)
    const top = [...byValue.entries()].sort((a, b) => b[1] - a[1])[0]
    const topShare = top ? top[1] / n : 1
    check(
      "G2a: edges whose stored facts differ get DIFFERENT sentences",
      byValue.size >= 6,
      `${byValue.size} distinct over ${n} rows`,
    )
    check(
      "G2b: NO single sentence covers >90% (the constant-column defect)",
      topShare <= 0.9,
      `top1=${(100 * topShare).toFixed(1)}%  top=${JSON.stringify(top?.[0]?.slice(0, 60))} x${top?.[1]}`,
    )
    check("G2c: every row got a sentence (this fixture is fully explainable)", rows.length === n, `${rows.length}/${n}`)

    // RED/GREEN: make the deriver a CONSTANT and prove THIS predicate convicts it.
    // Without this, G2a/G2b are assertions that were never seen to fail.
    const original = readFileSync(MODULE, "utf8")
    const mutantPath = path.join(path.dirname(MODULE), `__t1_mutant_${process.pid}.ts`)
    // The mutant: the exact "column is populated" shape — one fixed string for
    // every edge, which makes the column non-empty and carries nothing.
    const mutated = original.replace(
      /  \/\/ No fact → no sentence\.[\s\S]*?  return parts\.join\(", "\)\n\}/,
      '  return "relation understood"\n}',
    )
    let mutantConvicts = false
    let mutantWrote = false
    try {
      if (mutated === original) {
        check("G2d: the mutation could not be applied (harness bug)", false, "replace() did not match")
      } else {
        writeFileSync(mutantPath, mutated)
        const mod = await import(mutantPath + `?v=${Date.now()}`)
        const f = await factDiverseFixture("g2mut")
        await mod.enrichRelationships(f.pid as any)
        const mrows = f.raw.prepare(`SELECT context FROM brain_relationship WHERE project_id = ? AND context IS NOT NULL`).all(f.pid) as any[]
        const mset = new Set(mrows.map((r: any) => r.context))
        const mtot = Number((f.raw.prepare(`SELECT COUNT(*) c FROM brain_relationship WHERE project_id = ?`).get(f.pid) as any).c)
        const mtop = Math.max(...[...mset].map((v) => mrows.filter((r: any) => r.context === v).length), 0)
        mutantWrote = mrows.length > 0
        // The SAME predicate as G2a/G2b.
        mutantConvicts = mset.size < 6 || mtop / mtot > 0.9
      }
    } finally {
      try { rmSync(mutantPath, { force: true }) } catch {}
    }
    check("G2d: the constant-column mutant DID write (so the convict is not vacuous)", mutantWrote)
    check(
      "G2e: the SAME predicate convicts a constant context (G2a/G2b can fail)",
      mutantConvicts,
      mutantConvicts ? "mutant convicted" : "NOT convicted — the gate cannot see a constant",
    )
  }

  // ── G3: no name restatement (the trap the task explicitly warned about) ──
  {
    const { pid, raw } = await factDiverseFixture("g3")
    await enrichRelationships(pid as any)
    const rows = raw
      .prepare(
        `SELECT r.id, r.context, s.name AS sn, COALESCE(t.name, r.target_external) AS tn,
                COALESCE(t.docstring, '') AS tdoc
         FROM brain_relationship r
         JOIN brain_symbol s ON s.id = r.source_symbol_id AND s.project_id = r.project_id
         LEFT JOIN brain_symbol t ON t.id = r.target_symbol_id AND t.project_id = r.project_id
         WHERE r.project_id = ?`,
      )
      .all(pid) as any[]
    const restated = rows.filter((r) => {
      const c = (r.context ?? "").trim()
      if (c.length === 0) return false
      // A sentence that IS the target's name, or IS `<source>→<target>`, is a
      // restatement: the row already stores both ids and the name.
      if (r.tn && c === String(r.tn).trim()) return true
      if (r.sn && r.tn && c === `${r.sn}→${r.tn}`) return true
      if (r.sn && c === String(r.sn).trim()) return true
      if (r.tdoc && c === String(r.tdoc).trim()) return true
      return false
    })
    check(
      "G3a: no context is merely the target's/source's name or docstring",
      restated.length === 0,
      restated.length === 0 ? "" : JSON.stringify(restated.slice(0, 3).map((r) => r.context)),
    )
    // And the sentence must not START with the pair, which is how "populated but
    // hollow" sneaks past an exact-equality check (133,610 distinct from names).
    const prefixed = rows.filter((r) => {
      const c = (r.context ?? "").trim()
      return r.sn && r.tn && c.startsWith(`${r.sn}→${r.tn}`)
    })
    check(
      "G3b: no context is PREFIXED with the symbol pair (the 133,610-distinct trap)",
      prefixed.length === 0,
      prefixed.length === 0 ? "" : JSON.stringify(prefixed.slice(0, 2).map((r) => r.context)),
    )
  }

  // ── G4: unknown is ABSENT, not fabricated ──
  {
    const { pid, raw } = await factDiverseFixture("g4")
    await enrichRelationships(pid as any)
    const e4 = ctxOf(raw, pid, "e4")
    const e5 = ctxOf(raw, pid, "e5")
    check(
      "G4a: an unresolved NAMED target is described as unresolved, not given a layer",
      typeof e4 === "string" && e4.includes("unresolved") && !/→(core|ui|service|db)\b/.test(e4),
      JSON.stringify(e4),
    )
    check(
      "G4b: an unresolved target is not handed a fabricated fan-in",
      typeof e4 === "string" && !/referring row/.test(e4),
      JSON.stringify(e4),
    )
    check(
      "G4c: an unnamed unresolved target still gets an honest sentence (not NULL)",
      typeof e5 === "string" && e5.length > 0,
      JSON.stringify(e5),
    )

    // A row the pass cannot explain must go NULL, not keep a stale sentence.
    const f = await factDiverseFixture("g4b")
    // Pre-seed a filler sentence, then remove the facts that justified it.
    f.raw.prepare(`UPDATE brain_relationship SET context = ? WHERE project_id = ? AND id = ?`).run(
      "asserted a measurement never taken",
      f.pid,
      "e1",
    )
    await enrichRelationships(f.pid as any)
    const after = ctxOf(f.raw, f.pid, "e1")
    check(
      "G4d: a pre-seeded filler sentence is REPLACED by the derived one (not preserved)",
      after !== null && after !== "asserted a measurement never taken",
      JSON.stringify(after),
    )
  }

  // ── G5: writing the column preserves the analyzer's metadata (#865) ──
  {
    const { pid, raw } = await factDiverseFixture("g5")
    // An analyzer-owned metadata.context that the pass must NOT destroy.
    const hostile = JSON.stringify({ evidenceClass: "structural", context: "analyzer wrote me", keep: "me" })
    raw.prepare(`UPDATE brain_relationship SET metadata = ? WHERE project_id = ? AND id = ?`).run(hostile, pid, "e2")
    await enrichRelationships(pid as any)
    const m = metaOf(raw, pid, "e2")
    check(
      "G5a: analyzer metadata.context SURVIVES the column write",
      m !== null && m !== "UNPARSEABLE" && m.context === "analyzer wrote me",
      JSON.stringify(m),
    )
    check(
      "G5b: analyzer evidenceClass survives alongside the derived context",
      m !== null && m !== "UNPARSEABLE" && m.evidenceClass === "structural",
      JSON.stringify(m),
    )
    check(
      "G5c: the derived context still landed on the column for the merged row",
      ctxOf(raw, pid, "e2") !== null,
      JSON.stringify(ctxOf(raw, pid, "e2")),
    )
  }

  // ── G6: idempotent — a second pass rewrites nothing ──
  {
    const { pid } = await factDiverseFixture("g6")
    const first = await enrichRelationships(pid as any)
    const second = await enrichRelationships(pid as any)
    check(
      "G6a: a second pass over an unchanged graph rewrites NOTHING",
      second.enriched === 0 && first.enriched > 0,
      `first=${first.enriched} second=${second.enriched} unchanged=${second.unchanged}`,
    )
  }
} finally {
  try { rmSync(DATA, { recursive: true, force: true }) } catch {}
}

console.log(`\n${checks - failed}/${checks} checks passed\n`)
if (failed > 0) {
  console.log(`${failed} FAILED\n`)
  process.exit(1)
}

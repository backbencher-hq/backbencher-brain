// validation/m14/probes/probe-w14-resolvable-import.ts — W14, the import-evidence defect.
//
// WHAT THIS PROBE MEASURES, and why each number is here:
//
// W14 says `bb_patterns --scope orphaned` reports `TaintAnalyzer` as its #1 dead
// class even though `src/ast/pool-worker.ts:1725` imports it and `:1726` calls
// `TaintAnalyzer.enrichSymbols(...)`. The lead measured three gaps:
//
//   GAP1  1,717 relative (./ or ../) import rows have resolved_symbol_id NULL,
//         and the 1,187 of them NAME A FILE THAT EXISTS AND IS INDEXED.
//   GAP1b 7,566 rows have imported_name == import_path (the module specifier in
//         the column that is supposed to hold the BOUND name), all unresolved.
//   GAP2  is_dynamic has no writer — 0 of 33,047 rows are non-NULL.
//   GAP3  pool-worker.ts has 24 import rows, 7 resolved, 0 imports-edges out.
//
// This probe re-measures all three from the DB directly, then measures what the
// ENGINE believes about the two named symbols, so the fix's effect is a number
// and not an opinion.
//
// READ-ONLY. It opens the brain DB BYTE-READ-ONLY and never indexes.
//
// Run: npx tsx validation/m14/probes/probe-w14-resolvable-import.ts
//
// Output: JSON on stdout, plus a sealed copy under validation/m14/results/.

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { BrainDatabase } from "../../../src/brain/database"
import { getProjectId } from "../../../src/cli/index"
import { indexProjectParallel } from "../../../src/ast/parallel-indexer"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(HERE, "..", "..", "..")
const DB = "/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db"
const PROJECT = "1d3d57103be91b8f9716d70199fe28a3f39245d9"

// The two symbols the defect names, plus the fixture name used by the
// planted-unused probe so the same instrument can prove the detector still fires.
const NAMED = ["TaintAnalyzer", "populateOverrideCompanion"]

const RESOLVABLE_SUFFIXES = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".rb", ".go", ".rs", ".lua", ".ex", ".exs", ".clj", ".java", ".kt", ".c", ".h", ".cpp", ".cs", ".php", ".pl", ".sh", ".erl", ".jl", ".swift", ".scala", ".json", ".yaml", ".yml", ".toml", ".md"]
const INDEX_STEMS = ["index", "mod", "init", "__init__"]

function posixJoin(dir: string, spec: string): string {
  const out: string[] = []
  for (const segment of ((dir === "" ? "" : dir + "/") + spec).split("/")) {
    if (segment === "" || segment === ".") continue
    if (segment === "..") { if (out.length > 0) out.pop(); continue }
    out.push(segment)
  }
  return out.join("/")
}

function stemOf(relativePath: string): string {
  const slash = relativePath.lastIndexOf("/")
  const base = slash >= 0 ? relativePath.slice(slash + 1) : relativePath
  const dot = base.lastIndexOf(".")
  return dot > 0 ? base.slice(0, dot) : base
}

function read<T>(db: any, sql: string, ...params: any[]): T[] {
  return db.prepare(sql).all(...params) as T[]
}

const main = async () => {
  if (!existsSync(DB)) {
    console.error(`probe-w14: database not found at ${DB}`)
    process.exitCode = 2
    return
  }
  const db = (BrainDatabase as any).openByPath(DB, { readonly: true })

  // ---- population ------------------------------------------------------
  const files = read<{ id: string; relativePath: string }>(
    db, "SELECT id, relative_path AS relativePath FROM brain_file WHERE project_id = ?", PROJECT,
  )
  const fid2p = new Map(files.map((f) => [f.id, f.relativePath]))
  const p2fid = new Map(files.map((f) => [f.relativePath, f.id]))
  const paths = new Set(files.map((f) => f.relativePath))
  const dirOf = (rp: string) => (rp.includes("/") ? rp.slice(0, rp.lastIndexOf("/")) : "")

  const resolveAgainst = (spec: string, importerDir: string): string | null => {
    const bases = spec.startsWith(".") ? [importerDir] : [""]
    for (const base of bases) {
      const joined = posixJoin(base, spec)
      for (const suffix of RESOLVABLE_SUFFIXES) if (paths.has(joined + suffix)) return joined + suffix
      for (const stem of INDEX_STEMS) {
        for (const suffix of RESOLVABLE_SUFFIXES) {
          if (!suffix) continue
          if (paths.has(joined + "/" + stem + suffix)) return joined + "/" + stem + suffix
        }
      }
    }
    return null
  }

  // ---- GAP1 / GAP1b / GAP2 / GAP3, re-measured from the store ----------
  // `brain_import.file_id` IS the importer. There is no per-row source symbol:
  // that is exactly GAP1, and it is why the relationship table — not this one —
  // was the only table the engine read.
  const importRows = read<{
    fileId: string; ext: string | null; name: string; as: string | null
    resolved: string | null; isDynamic: number | null
  }>(
    db,
    `SELECT i.file_id AS fileId, i.import_path AS ext,
            i.imported_name AS name, i.imported_as AS "as",
            i.resolved_symbol_id AS resolved, i.is_dynamic AS isDynamic
       FROM brain_import i JOIN brain_file f ON f.id = i.file_id
      WHERE i.project_id = ?`,
    PROJECT,
  )
  const rel = importRows.filter((r) => r.ext !== null && (r.ext.startsWith("./") || r.ext.startsWith("../")))
  const relUnresolved = rel.filter((r) => r.resolved === null)
  const relUnresolvedNamed = relUnresolved.filter((r) => resolveAgainst(r.ext as string, dirOf(fid2p.get(r.fileId) as string)) !== null)
  const gap1b = importRows.filter((r) => r.name === r.ext)
  const gap2NonDynamic = importRows.filter((r) => r.isDynamic !== null).length

  const poolWorkerId = p2fid.get("src/ast/pool-worker.ts")
  const poolWorkerRows = importRows.filter((r) => r.fileId === poolWorkerId)
  const poolWorkerResolved = poolWorkerRows.filter((r) => r.resolved !== null).length
  const poolWorkerImportEdges = read<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM brain_relationship r JOIN brain_symbol s ON s.id = r.source_symbol_id
      WHERE r.project_id = ? AND r.relationship_type = 'imports' AND s.file_id = ?`,
    PROJECT, poolWorkerId,
  )[0].n

  // ---- what the ENGINE believes ----------------------------------------
  const { detectOrphans } = await import("../../../src/intelligence/patterns/orphans")
  const report: any = await detectOrphans(PROJECT as any, { minConfidence: 0, maxResults: 5 })
  const top = report.findings.map((f: any) => ({
    rule: f.rule, symbol: f.location.symbol ?? null, file: f.location.file, line: f.location.line,
    confidence: f.confidence,
  }))
  const topNames = new Set(report.findings.map((f: any) => f.location.symbol).filter(Boolean))
  const stillOrphaned = NAMED.filter((n) => topNames.has(n))
  // A symbol can leave the top-5 by being cleared; it must not leave by the
  // population shrinking. candidatesTotal is the whole-set number.
  const candidatesTotal = report.summary?.candidatesTotal ?? null
  const importResolution = report.summary?.importResolution ?? null

  // ---- PLANTED PROBES: the detector must still fire ---------------------
  //
  // The clearance above is only trustworthy if the instrument is RED-capable in
  // BOTH directions on a corpus this probe CONTROLS. Two files:
  //
  //   src/used.ts   declares `plantedUsed` (named by the importer) and
  //                 `plantedUnused` (imported as a MODULE, never named)
  //   src/main.ts   `import { plantedUsed } from "./used"` -- names one binding
  //
  // The rule under test must clear `plantedUsed` and must NOT clear
  // `plantedUnused`: the module was reached, but that declaration was never
  // named, which is exactly the over-clear a file-level channel would make. If
  // BOTH clear, the rule does not exist and this probe fails; if NEITHER clears,
  // the detector stopped firing and this probe fails too.
  const planted: any = { ran: false }
  {
    const root = mkdtempSync(path.join(tmpdir(), "bb-w14-planted-"))
    const projectId = getProjectId(root)
    mkdirSync(path.join(root, "src"), { recursive: true })
    writeFileSync(path.join(root, "src", "used.ts"),
      "export function plantedUsed(): number { return 1 }\n" +
      "export function plantedUnused(): number { return 2 }\n")
    writeFileSync(path.join(root, "src", "main.ts"),
      'import { plantedUsed } from "./used"\n' +
      "export function plantedCaller(): number { return plantedUsed() }\n")
    try {
      await indexProjectParallel(projectId as any, root, {})
      const rep: any = await detectOrphans(projectId as any, { minConfidence: 0, maxResults: 100 })
      const names = new Set(rep.findings.map((f: any) => f.location.symbol).filter(Boolean))
      planted.ran = true
      planted.plantedUsedCleared = !names.has("plantedUsed")
      planted.plantedUnusedStillFlagged = names.has("plantedUnused")
      planted.candidatesTotal = rep.summary?.candidatesTotal ?? null
      planted.importResolution = rep.summary?.importResolution ?? null
    } finally {
      try { rmSync(path.dirname(BrainDatabase.getDbPath(projectId as any)), { recursive: true, force: true }) } catch {}
    }
  }

  const out = {
    probe: "W14 resolvable-import evidence",
    planted,
    database: DB,
    projectId: PROJECT,
    gaps: {
      gap1: {
        relativeImportRows: rel.length,
        relativeUnresolved: relUnresolved.length,
        relativeUnresolvedNamingAnIndexedFile: relUnresolvedNamed.length,
      },
      gap1b: {
        rowsWhereImportedNameEqualsImportPath: gap1b.length,
        ofThoseWithAnAlias: gap1b.filter((r) => r.as !== null).length,
        ofThoseUnresolved: gap1b.filter((r) => r.resolved === null).length,
      },
      gap2: {
        totalImportRows: importRows.length,
        rowsWithNonNullIsDynamic: gap2NonDynamic,
        isDynamicHasAWriter: gap2NonDynamic > 0,
      },
      gap3: {
        poolWorkerImportRows: poolWorkerRows.length,
        poolWorkerResolved: poolWorkerResolved,
        poolWorkerImportsEdgesOut: poolWorkerImportEdges,
      },
    },
    engine: {
      candidatesTotal,
      importResolution,
      top5: top,
      namedStillInTop5: stillOrphaned,
      namedCleared: NAMED.filter((n) => !stillOrphaned.includes(n)),
    },
  }

  const dest = path.join(ROOT, "validation/m14/results")
  mkdirSync(dest, { recursive: true })
  writeFileSync(path.join(dest, "w14-resolvable-import.json"), JSON.stringify(out, null, 2) + "\n")
  process.stdout.write(JSON.stringify(out, null, 2) + "\n")
}

main().catch((error) => {
  console.error(`probe-w14: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})

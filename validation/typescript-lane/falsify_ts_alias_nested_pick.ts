#!/usr/bin/env -S npx tsx
/**
 * TYPESCRIPT — FALSIFIER for the alias nested-pick fix (pass + repair), three independent controls.
 *
 * ## What it proves
 *
 * A. PASS — synthetic fixture whose schema is copied from the real store's DDL (brain_file,
 *    brain_symbol, brain_relationship; not hand-typed). A module declares a nested member AND a
 *    module-level export of the same name; a caller imports the export under an alias and calls
 *    the alias. The OLD pass (the pinned HEAD blob `079f9423…` of `typescript-alias-rebind.ts`) binds
 *    the NESTED member; the FIXED pass binds the MODULE-LEVEL export. A module whose only
 *    declaration of the name is nested is DECLINED (`keptNestedOnly`), never bound; a module with
 *    nested member + two module-level declarations picks the deterministic module-level one.
 *
 * B. REPAIR — the same fixture is first damaged by the old pass, then the repair plan is applied:
 *    the nested pick with ONE module-level declaration is re-bound to it; the nested pick with TWO
 *    module-level declarations is un-bound (ambiguity is not guessed) with the
 *    `withdrawn-ts-alias-nested-pick-ambiguous` policy; the nested-only pick (zero module-level) is
 *    un-bound; a second run is a no-op; the fixed pass afterwards rebounds 0.
 *
 * C. REAL STORE COPY (optional) — given `--copy <db>` and `--corpus <root>`: the 415 alias-basis
 *    rows of the copy are reset to un-bound (same metadata minus the alias keys), the FIXED pass is
 *    re-run over the copy, and its targets must equal the targets of the repaired store: 415
 *    module-level targets, 0 nested, 0 left unbound, same target on all 415 rows. This proves the
 *    fix's selection rule IS the repair's rule and regenerates the repaired state from scratch.
 *
 * Exit code 0 only when every control passes. Nothing here writes to the live store; the fixture is
 * built under `.tmp-ts-alias/` and removed unless `--keep`.
 *
 * Usage:
 *   npx tsx validation/typescript-lane/falsify_ts_alias_nested_pick.ts
 *   npx tsx validation/typescript-lane/falsify_ts_alias_nested_pick.ts --copy <db> --corpus <root>
 */
import Database, { type Database as DatabaseType } from "better-sqlite3"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import {
  applyTypeScriptAliasRebind,
  TS_ALIAS_REBIND_BASIS,
} from "../../src/ast/typescript-alias-rebind"
import {
  applyAliasNestedPickRepair,
  planAliasNestedPickRepair,
  TS_ALIAS_NESTED_REPAIR_POLICY,
} from "./repair_ts_alias_nested_picks"

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, "../..")
const PID = "falsify-fixture-project"
const LIVE_PID = "14458e3b109b975bf3601a82a4f378cedebb6aef"
/** The pre-fix blob of src/ast/typescript-alias-rebind.ts (HEAD at the time of the fix). */
const OLD_BLOB = "079f9423477b3a7b111881f0c00f915c838b5e64"

// ── schema: extracted from the LIVE store's DDL, never typed by hand ────────────────────────────
function schemaSqlFor(dbPath: string): string {
  const live = new Database(dbPath, { readonly: true })
  try {
    const rows = live
      .prepare(
        `SELECT sql FROM sqlite_master
          WHERE type IN ('table','index') AND sql IS NOT NULL
            AND tbl_name IN ('brain_file','brain_symbol','brain_relationship','brain_index_status')
            AND name NOT LIKE 'sqlite_%'`,
      )
      .all() as Array<{ sql: string }>
    // sqlite_master stores DDL without the trailing semicolon; join and terminate each statement.
    return rows.map((r) => `${r.sql.replace(/;\s*$/, "")};`).join("\n")
  } finally {
    live.close()
  }
}

interface Fixture {
  dbPath: string
  root: string
}

/**
 * Fixture layout:
 *   src/mod.ts        IPath{parse,run} + CliMain{run} (nested) AND module-level `parse`/`run`
 *   src/nestedOnly.ts IOnly{onlyNested} — the name `onlyNested` exists ONLY nested there
 *   src/twice.ts      ITwice{twice} nested + A.twice + B.twice module-level; same for twice2
 *   src/caller.ts     aliases import from those modules and call the aliases
 */
function buildFixture(dir: string, schema: string): Fixture {
  const root = join(dir, "corpus")
  mkdirSync(join(root, "src"), { recursive: true })
  writeFileSync(
    join(root, "src/mod.ts"),
    [
      `export interface IPath {`,
      `    parse(p: string): string;`,
      `    run(x: number): number;`,
      `}`,
      `export class CliMain {`,
      `    run(x: number): number { return x }`,
      `}`,
      `export const parse = (p: string): string => p;`,
      `export async function run(x: number): Promise<number> { return x }`,
      ``,
    ].join("\n"),
  )
  writeFileSync(
    join(root, "src/nestedOnly.ts"),
    [
      `export interface IOnly {`,
      `    onlyNested(): void;`,
      `}`,
      ``,
    ].join("\n"),
  )
  writeFileSync(
    join(root, "src/twice.ts"),
    [
      `export interface ITwice { twice(): void; }`,
      `export const twice = 1;`,
      `export function twice() { return 2 }`,
      `export interface ITwice2 { twice2(): void; }`,
      `export const twice2 = 1;`,
      `export function twice2() { return 2 }`,
      ``,
    ].join("\n"),
  )
  writeFileSync(
    join(root, "src/caller.ts"),
    [
      `import { parse as pathParse, run as runCli } from './mod.js';`,
      `import { onlyNested as onlyNestedAlias } from './nestedOnly.js';`,
      `import { twice as twiceAlias, twice2 as twiceAlias2 } from './twice.js';`,
      `export function caller(): void {`,
      `    const p = pathParse('x');`,
      `    runCli(p as any);`,
      `    onlyNestedAlias();`,
      `    twiceAlias();`,
      `    twiceAlias2();`,
      `}`,
      ``,
    ].join("\n"),
  )

  const dbPath = join(dir, "fixture.db")
  const db = new Database(dbPath)
  db.exec(schema)
  const file = db.prepare(
    `INSERT INTO brain_file (id, project_id, path, relative_path, file_hash, language)
     VALUES (?, ?, ?, ?, 'h', 'typescript')`,
  )
  const files: Record<string, string> = {
    "src/mod.ts": "f-mod",
    "src/nestedOnly.ts": "f-nested",
    "src/twice.ts": "f-twice",
    "src/caller.ts": "f-caller",
  }
  for (const [rel, id] of Object.entries(files)) file.run(id, PID, `${root}/${rel}`, rel)
  const sym = db.prepare(
    `INSERT INTO brain_symbol (id, project_id, file_id, name, qualified_name, symbol_type, line_start, line_end,
       owner_symbol_id, scope_kind, visibility)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  const S = (id: string, fileId: string, name: string, line: number, type: string, owner: string | null = null) =>
    sym.run(id, PID, fileId, name, name, type, line, line + 3, owner, owner ? "nested" : "top", "public")

  S("mod:IPath", "f-mod", "IPath", 1, "interface")
  S("mod:IPath.parse", "f-mod", "parse", 2, "method", "mod:IPath")
  S("mod:IPath.run", "f-mod", "run", 3, "method", "mod:IPath")
  S("mod:CliMain", "f-mod", "CliMain", 5, "class")
  S("mod:CliMain.run", "f-mod", "run", 6, "method", "mod:CliMain")
  S("mod:parse", "f-mod", "parse", 8, "constant")
  S("mod:run", "f-mod", "run", 9, "function")
  // nestedOnly.ts: ONLY a nested member, no module-level declaration
  S("nested:IOnly", "f-nested", "IOnly", 1, "interface")
  S("nested:IOnly.onlyNested", "f-nested", "onlyNested", 2, "method", "nested:IOnly")
  // twice.ts: nested member BEFORE the module-level declarations
  S("twice:ITwice", "f-twice", "ITwice", 1, "interface")
  S("twice:ITwice.twice", "f-twice", "twice", 1, "method", "twice:ITwice")
  S("twice:A.twice", "f-twice", "twice", 2, "constant")
  S("twice:B.twice", "f-twice", "twice", 3, "function")
  S("twice:ITwice2", "f-twice", "ITwice2", 4, "interface")
  S("twice:ITwice2.twice2", "f-twice", "twice2", 5, "method", "twice:ITwice2")
  S("twice:A.twice2", "f-twice", "twice2", 6, "constant")
  S("twice:B.twice2", "f-twice", "twice2", 7, "function")
  S("caller:caller", "f-caller", "caller", 4, "function")

  const rel = db.prepare(
    `INSERT INTO brain_relationship (id, project_id, source_symbol_id, target_symbol_id, target_external,
       relationship_type, confidence, line_number, is_cross_file, metadata)
     VALUES (?, ?, ?, NULL, ?, 'calls', 0.5, ?, 0, ?)`,
  )
  const rows: Array<[string, string, string, number]> = [
    ["rel:pathParse", "pathParse", "caller:caller", 5],
    ["rel:runCli", "runCli", "caller:caller", 6],
    ["rel:onlyNestedAlias", "onlyNestedAlias", "caller:caller", 7],
    ["rel:twiceAlias", "twiceAlias", "caller:caller", 8],
    ["rel:twiceAlias2", "twiceAlias2", "caller:caller", 9],
  ]
  for (const [id, alias, src, line] of rows) {
    rel.run(id, PID, src, alias, line, JSON.stringify({ calleeExpression: alias, line }))
  }
  db.close()
  return { dbPath, root }
}

function targetOf(db: DatabaseType, id: string): string | null {
  return (db.prepare(`SELECT target_symbol_id AS t FROM brain_relationship WHERE id = ?`).get(id) as any)?.t ?? null
}

/** Load the pre-fix module from the pinned blob and write it beside the fixture for import. */
async function oldPassModule(dir: string): Promise<any> {
  const oldPath = join(dir, "old-typescript-alias-rebind.ts")
  const text = execFileSync("git", ["cat-file", "blob", OLD_BLOB], { cwd: REPO, encoding: "utf8" })
  writeFileSync(oldPath, text)
  return import(`file://${oldPath}`)
}

/** Damage a fixture the way the old pass did: bind alias rows to the old earliest-line picks. */
function damageWithOldPass(dbPath: string, oldMod: any, root: string): any {
  const db = new Database(dbPath)
  const res = oldMod.applyTypeScriptAliasRebind(db, PID, root)
  db.close()
  return res
}

async function main() {
  const args = process.argv.slice(2)
  const keep = args.includes("--keep")
  const copyIdx = args.indexOf("--copy")
  const corpusIdx = args.indexOf("--corpus")
  const copyDb = copyIdx >= 0 ? args[copyIdx + 1] : null
  const corpus = corpusIdx >= 0 ? args[corpusIdx + 1] : null
  const liveDb = join(REPO, `.tmp-ts-lane/bb-data/projects/${LIVE_PID}/brain.db`)
  const schemaSource = copyDb ?? liveDb
  if (!existsSync(schemaSource)) {
    console.error(`no schema source: ${schemaSource}`)
    process.exit(2)
  }
  const schema = schemaSqlFor(schemaSource)
  mkdirSync(join(REPO, ".tmp-ts-alias"), { recursive: true })
  const work = mkdtempSync(join(REPO, ".tmp-ts-alias", "falsify-"))
  const oldMod = await oldPassModule(work)

  let failed = 0
  const check = (name: string, cond: boolean, detail: string) => {
    console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}: ${detail}`)
    if (!cond) failed++
  }

  try {
    // ── A. PASS CONTROL ─────────────────────────────────────────────────────────────────────────
    console.log("A. PASS — old snapshot vs fixed pass on a synthetic fixture")
    const fix = buildFixture(join(work, "a"), schema)
    {
      // Old pass on a copy (damage), then the fixed pass on the pristine fixture.
      const damaged = fix.dbPath + ".old"
      copyFileSync(fix.dbPath, damaged)
      const oldRes = damageWithOldPass(damaged, oldMod, fix.root)
      const oldDb = new Database(damaged, { readonly: true })
      console.log(
        `    old pass: scanned ${oldRes.scanned}, rebound ${oldRes.rebound}; pathParse->${targetOf(oldDb, "rel:pathParse")}, runCli->${targetOf(oldDb, "rel:runCli")}, twiceAlias->${targetOf(oldDb, "rel:twiceAlias")}`,
      )
      check("old picks NESTED for parse", targetOf(oldDb, "rel:pathParse") === "mod:IPath.parse", `target=${targetOf(oldDb, "rel:pathParse")}`)
      check("old picks NESTED for run", targetOf(oldDb, "rel:runCli") === "mod:IPath.run", `target=${targetOf(oldDb, "rel:runCli")}`)
      check("old picks NESTED for nested-only name", targetOf(oldDb, "rel:onlyNestedAlias") === "nested:IOnly.onlyNested", `target=${targetOf(oldDb, "rel:onlyNestedAlias")}`)
      oldDb.close()

      const db = new Database(fix.dbPath)
      const res = applyTypeScriptAliasRebind(db, PID, fix.root)
      console.log(
        `    fixed pass: scanned ${res.scanned}, rebound ${res.rebound}, nestedPickAvoided ${res.nestedPickAvoided}, keptNestedOnly ${res.keptNestedOnly}`,
      )
      check("fixed picks MODULE-LEVEL for parse", targetOf(db, "rel:pathParse") === "mod:parse", `target=${targetOf(db, "rel:pathParse")}`)
      check("fixed picks MODULE-LEVEL for run", targetOf(db, "rel:runCli") === "mod:run", `target=${targetOf(db, "rel:runCli")}`)
      check("nestedPickAvoided = 4 (parse, run, twice, twice2)", res.nestedPickAvoided === 4, `count=${res.nestedPickAvoided}`)
      check("nested-only alias is DECLINED", targetOf(db, "rel:onlyNestedAlias") === null, `target=${targetOf(db, "rel:onlyNestedAlias")}`)
      check("nested-only row is keptNestedOnly=1", res.keptNestedOnly === 1, `count=${res.keptNestedOnly}`)
      check("nested + two module-level picks first module-level (twice)", targetOf(db, "rel:twiceAlias") === "twice:A.twice", `target=${targetOf(db, "rel:twiceAlias")}`)
      check("nested + two module-level picks first module-level (twice2)", targetOf(db, "rel:twiceAlias2") === "twice:A.twice2", `target=${targetOf(db, "rel:twiceAlias2")}`)
      const res2 = applyTypeScriptAliasRebind(db, PID, fix.root)
      check("fixed pass is idempotent (rerun rebounds 0)", res2.rebound === 0, `rebound on rerun=${res2.rebound}`)
      db.close()
    }

    // ── B. REPAIR CONTROL (both directions) ────────────────────────────────────────────────────
    console.log("B. REPAIR — old-damaged fixture repaired to module-level; ambiguous + no-module-level un-bound; idempotent")
    const rep = buildFixture(join(work, "b"), schema)
    {
      const oldRes = damageWithOldPass(rep.dbPath, oldMod, rep.root)
      const db = new Database(rep.dbPath)
      console.log(`    old pass damaged: rebound ${oldRes.rebound}`)
      check("damaged state has nested target for pathParse", targetOf(db, "rel:pathParse") === "mod:IPath.parse", `target=${targetOf(db, "rel:pathParse")}`)
      const plan = planAliasNestedPickRepair(db, PID)
      console.log(
        `    repair plan: aliasBasisRows ${plan.aliasBasisRows}, nestedTargetRows ${plan.nestedTargetRows}, rebind ${plan.rebind}, unbind ${plan.unbind}`,
      )
      const byId = Object.fromEntries(plan.plan.map((p) => [p.id, p]))
      check(
        "plan rebinds pathParse -> mod:parse",
        byId["rel:pathParse"]?.action === "rebind" && byId["rel:pathParse"]?.newTarget === "mod:parse",
        JSON.stringify(byId["rel:pathParse"] ? { a: byId["rel:pathParse"].action, t: byId["rel:pathParse"].newTarget } : null),
      )
      check(
        "plan rebinds runCli -> mod:run",
        byId["rel:runCli"]?.action === "rebind" && byId["rel:runCli"]?.newTarget === "mod:run",
        JSON.stringify(byId["rel:runCli"] ? { a: byId["rel:runCli"].action, t: byId["rel:runCli"].newTarget } : null),
      )
      check(
        "plan UN-BINDS ambiguous twiceAlias (2 module-level)",
        byId["rel:twiceAlias"]?.action === "unbind" && byId["rel:twiceAlias"]?.moduleLevelCandidates === 2,
        JSON.stringify(byId["rel:twiceAlias"] ? { a: byId["rel:twiceAlias"].action, r: byId["rel:twiceAlias"].reason } : null),
      )
      check(
        "plan UN-BINDS ambiguous twiceAlias2 (2 module-level)",
        byId["rel:twiceAlias2"]?.action === "unbind" && byId["rel:twiceAlias2"]?.moduleLevelCandidates === 2,
        JSON.stringify(byId["rel:twiceAlias2"] ? { a: byId["rel:twiceAlias2"].action, r: byId["rel:twiceAlias2"].reason } : null),
      )
      check(
        "plan UN-BINDS nested-only onlyNestedAlias (0 module-level)",
        byId["rel:onlyNestedAlias"]?.action === "unbind" && byId["rel:onlyNestedAlias"]?.moduleLevelCandidates === 0,
        JSON.stringify(byId["rel:onlyNestedAlias"] ? { a: byId["rel:onlyNestedAlias"].action, r: byId["rel:onlyNestedAlias"].reason } : null),
      )

      const res = applyAliasNestedPickRepair(db, PID)
      console.log(`    applied ${res.applied}, settled ${res.settled}, remainingNested ${res.remainingNested}`)
      check("repair re-binds pathParse to mod:parse", targetOf(db, "rel:pathParse") === "mod:parse", `target=${targetOf(db, "rel:pathParse")}`)
      check("repair re-binds runCli to mod:run", targetOf(db, "rel:runCli") === "mod:run", `target=${targetOf(db, "rel:runCli")}`)
      check("repair un-binds ambiguous twiceAlias", targetOf(db, "rel:twiceAlias") === null, `target=${targetOf(db, "rel:twiceAlias")}`)
      check("repair un-binds nested-only onlyNestedAlias", targetOf(db, "rel:onlyNestedAlias") === null, `target=${targetOf(db, "rel:onlyNestedAlias")}`)
      const meta = JSON.parse((db.prepare(`SELECT metadata m FROM brain_relationship WHERE id='rel:twiceAlias'`).get() as any).m)
      check(
        "un-bound row carries withdrawal policy + reason, basis removed",
        meta.bindingPolicy === TS_ALIAS_NESTED_REPAIR_POLICY &&
          meta.withdrawnFromBasis === TS_ALIAS_REBIND_BASIS &&
          meta.bindingBasis === undefined,
        `policy=${meta.bindingPolicy} reason=${meta.reasonCode} basis=${meta.bindingBasis}`,
      )
      check("remainingNested is 0", res.remainingNested === 0, `remaining=${res.remainingNested}`)
      const again = applyAliasNestedPickRepair(db, PID)
      check(
        "repair is idempotent (second run plans 0)",
        again.census.plan.length === 0 && again.applied === 0,
        `plan=${again.census.plan.length} applied=${again.applied}`,
      )
      const res3 = applyTypeScriptAliasRebind(db, PID, rep.root)
      check("fixed pass after repair rebounds 0", res3.rebound === 0, `rebound=${res3.rebound}`)
      db.close()
    }

    // ── C. REAL STORE COPY (optional) ──────────────────────────────────────────────────────────
    if (copyDb && corpus) {
      console.log("C. REAL STORE COPY — reset alias rows, re-run FIXED pass, compare with repaired targets")
      const db = new Database(copyDb)
      const before = db
        .prepare(
          `SELECT r.id AS id, r.target_symbol_id AS t FROM brain_relationship r
            WHERE r.project_id = ? AND json_extract(COALESCE(r.metadata,'{}'), '$.bindingBasis') = ?
              AND r.target_symbol_id IS NOT NULL`,
        )
        .all(LIVE_PID, TS_ALIAS_REBIND_BASIS) as Array<{ id: string; t: string }>
      console.log(`    alias-basis bound rows on copy: ${before.length}`)
      check("copy carries the 415 alias-basis rows", before.length === 415, `rows=${before.length}`)
      const repaired = new Map(before.map((r) => [r.id, r.t]))
      const cleared = Number(
        db
          .prepare(
            `UPDATE brain_relationship
                SET target_symbol_id = NULL, is_cross_file = 0,
                    metadata = json_remove(COALESCE(metadata,'{}'), '$.bindingBasis', '$.aliasNestedPickRepair',
                                           '$.aliasRebind', '$.aliasRebindProof')
              WHERE project_id = ? AND json_extract(COALESCE(metadata,'{}'), '$.bindingBasis') = ?`,
          )
          .run(LIVE_PID, TS_ALIAS_REBIND_BASIS)?.changes ?? 0,
      )
      check("cleared all 415 alias-basis rows", cleared === 415, `cleared=${cleared}`)
      const res = applyTypeScriptAliasRebind(db, LIVE_PID, corpus)
      console.log(
        `    fixed pass over reset copy: scanned ${res.scanned}, rebound ${res.rebound}, nestedPickAvoided ${res.nestedPickAvoided}, keptNestedOnly ${res.keptNestedOnly}`,
      )
      check("fixed pass re-binds exactly the 415 rows", res.rebound === 415, `rebound=${res.rebound}`)
      check("fixed pass avoided the nested pick on the 32 rows", res.nestedPickAvoided === 32, `nestedPickAvoided=${res.nestedPickAvoided}`)
      const after = db
        .prepare(
          `SELECT r.id AS id, r.target_symbol_id AS t FROM brain_relationship r
            WHERE r.project_id = ? AND json_extract(COALESCE(r.metadata,'{}'), '$.bindingBasis') = ?`,
        )
        .all(LIVE_PID, TS_ALIAS_REBIND_BASIS) as Array<{ id: string; t: string }>
      const afterMap = new Map(after.map((r) => [r.id, r.t]))
      let same = 0, diff = 0, missing = 0
      for (const [id, t] of repaired) {
        if (!afterMap.has(id)) { missing++; continue }
        if (afterMap.get(id) === t) same++
        else diff++
      }
      check(
        "regenerated targets equal repaired targets (all 415)",
        same === 415 && diff === 0 && missing === 0,
        `same=${same} diff=${diff} missing=${missing}`,
      )
      const nested = (db
        .prepare(
          `SELECT COUNT(*) c FROM brain_relationship r JOIN brain_symbol t ON t.id = r.target_symbol_id
            WHERE r.project_id = ? AND json_extract(COALESCE(r.metadata,'{}'), '$.bindingBasis') = ?
              AND t.owner_symbol_id IS NOT NULL`,
        )
        .get(LIVE_PID, TS_ALIAS_REBIND_BASIS) as any).c as number
      check("no nested target after fixed pass", nested === 0, `nested=${nested}`)
      db.close()
    } else {
      console.log("C. REAL STORE COPY — skipped (pass --copy <db> --corpus <root>)")
    }
  } finally {
    if (!keep) rmSync(work, { recursive: true, force: true })
    else console.log(`kept: ${work}`)
  }
  console.log(failed === 0 ? "\nFALSIFIER: ALL CONTROLS PASS" : `\nFALSIFIER: ${failed} FAILED`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })

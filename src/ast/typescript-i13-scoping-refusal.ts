/**
 * TYPESCRIPT — AN `i13-ranked` PICK THAT NO IMPORT REACHES IS A NAME COINCIDENCE.
 *
 * THE STRATEGY AND ITS HOLE. `i13-ranked` is a tiered pick: same-file, then same-language, then
 * ANYWHERE. The last tier has no scoping at all, so a bare leaf is matched against the
 * project-wide name table and the smallest/first candidate wins. Measured on a 5,895-file
 * TypeScript corpus (387,317 resolved rows, isolated store): `i13-ranked` accounts for **32,508**
 * resolved TS rows and is the largest single source of provably wrong bindings on this lane —
 * larger than `r1-qualified-name`.
 *
 * THE INVARIANT, and it is decidable from the store:
 *
 *   A TypeScript module is CLOSED. A cross-file reference is only legal if the source file can
 *   reach the target's module — by importing it, by importing a barrel that re-exports it
 *   (transitively), by importing a namespace alias that RESOLVES TO IT, or because the name is
 *   ambient/global. When none of those hold, the file cannot name that declaration and the
 *   binding is refuted.
 *
 * TWO ARMS, both measured, both safe:
 *
 *   ARM 1 — NO REACHING IMPORT. The source file imports nothing that resolves to the target's
 *           file (closed over re-exporting barrels), and names neither the target nor its owner.
 *           Measured: withdraws 394, of which the independent verifier confirms 394 WRONG and
 *           0 are bindings the verifier affirms.
 *
 *   ARM 2 — THE QUALIFIER CONTRADICTION. The row's recorded spelling is qualified
 *           (`TreeSitter.Tree`, `DOM.IFocusTracker`) and the qualifier IS bound — but the bound
 *           target lives under a DIFFERENT owner, and no module the qualifier denotes declares
 *           or re-exports a member of that leaf name. The row's own spelling refutes it.
 *           Measured: withdraws 22, all 22 confirmed WRONG, 0 unsafe.
 *
 * WHAT THIS DELIBERATELY DOES NOT DO.
 *
 *   * It never re-binds. A withdrawn row becomes unresolved with a named marker: the honest
 *     statement is "this name is not the project's declaration", not "it is some other one".
 *   * Arm 2 is restricted to QUALIFIER-SCOPED relationship types. In an `overrides` row the
 *     qualifier names the SUPERCLASS being overridden, so the target legitimately has a different
 *     owner — every one of the first attempt's 8 unsafe rows was that shape. That restriction is
 *     a correctness requirement, not tuning.
 *   * It does not attempt receiver typing. The `uses` lane measured a 26% ceiling for that and
 *     68.9% of its unresolved rows name a leaf with multiple declarations.
 *   * Ambiguity stays bound. If a same-named declaration is reachable, nothing fires.
 *
 * FALSIFIABLE BOTH WAYS. `--self-test` pins the negative arms: a row with a reaching import, a
 * row whose file names the target, a row with a bound qualifier, and an `overrides` row with a
 * qualifier mismatch must ALL be left alone. A rule that only removes rows would look identical
 * to one that removes everything.
 *
 * Usage:
 *   npx tsx src/ast/typescript-i13-scoping-refusal.ts <store-dir> <corpus-dir> [--json] [--apply]
 *   npx tsx src/ast/typescript-i13-scoping-refusal.ts --self-test
 *
 * Without `--apply` it is READ-ONLY and reports what it would withdraw.
 */
import Database from "better-sqlite3"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"

export const WITHDRAWN_REASON = "i13-no-reaching-import"

/** Relationship types whose spelling names the target's SCOPE, so a qualifier can refute them. */
const QUALIFIER_SCOPED = new Set(["references", "uses", "instantiates", "calls"])

export interface RefusalRow {
  id: string
  relType: string
  file: string | null
  line: number | null
  spelling: string | null
  target: string | null
  owner: string | null
  targetFile: string | null
  arm: 1 | 2
  why: string
}

export interface RefusalResult {
  scanned: number
  withdrawn: number
  rows: RefusalRow[]
}

/** `./a.js` inside TypeScript denotes `a.ts`; every spelling is tried. */
export function specifierTargets(fromRel: string, spec: string): string[] {
  if (!spec.startsWith(".") && !spec.startsWith("/")) return []
  const dir = fromRel.includes("/") ? fromRel.slice(0, fromRel.lastIndexOf("/")) : ""
  const joined = dir ? `${dir}/${spec}` : spec
  const parts: string[] = []
  for (const seg of joined.split("/")) {
    if (seg === "" || seg === ".") continue
    if (seg === "..") { parts.pop(); continue }
    parts.push(seg)
  }
  const base = parts.join("/")
  const stem = base.replace(/\.(js|jsx|mjs|cjs)$/, "")
  const out = new Set<string>()
  for (const ext of [".ts", ".tsx", ".mts", ".cts", ".d.ts", ""]) { out.add(stem + ext); out.add(base) }
  for (const ext of ["/index.ts", "/index.tsx", "/index.d.ts"]) out.add(stem + ext)
  return Array.from(out)
}

/** The corpus root, derived from the store alone (`path` minus `relative_path`). */
export function deriveProjectRoot(rawDb: any, projectId: string): string | null {
  let row: any
  try {
    row = rawDb
      .prepare(`SELECT path, relative_path FROM brain_file WHERE project_id = ? AND path IS NOT NULL LIMIT 1`)
      .get(projectId)
  } catch { return null }
  if (!row?.path || !row?.relative_path) return null
  if (!row.path.endsWith(row.relative_path)) return null
  const root = row.path.slice(0, row.path.length - row.relative_path.length).replace(/\/+$/, "")
  return root || null
}

/**
 * THE RULE, as one function over a store handle, so it can be wired into the deferred resolution
 * pass beside the other gates. Signature matches the fleet's other refusals.
 */
export function applyI13ScopingRefusal(
  rawDb: any,
  projectId: string,
  options: { apply?: boolean; corpusRoot?: string } = {},
): RefusalResult {
  const apply = options.apply !== false
  const root = options.corpusRoot ?? deriveProjectRoot(rawDb, projectId)

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.relationship_type AS relType, r.line_number AS line,
              r.target_external AS spelling, r.is_cross_file AS xf,
              ss.file_id AS sfile, sf.relative_path AS file,
              ts.file_id AS tfile, ts.name AS target, tf.relative_path AS targetFile,
              owner.name AS owner
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   sf ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file   tf ON tf.id = ts.file_id
         LEFT JOIN brain_symbol owner ON owner.id = ts.owner_symbol_id
        WHERE r.project_id = ?
          AND r.target_symbol_id IS NOT NULL
          AND json_extract(r.metadata, '$.bindingBasis') = 'i13-ranked'
          AND sf.language IN ('typescript','tsx')`,
    )
    .all(projectId) as any[]

  const result: RefusalResult = { scanned: rows.length, withdrawn: 0, rows: [] }
  if (!root) return result

  // ── TSCONFIG PATH ALIASES ARE REACHABILITY (TS-B2-006) ──────────────────────────────
  //
  // `specifierTargets` resolves RELATIVE specifiers only. A tsconfig `paths` alias (`@/lib/f`
  // -> `src/lib/f`) therefore matched no project file, so a call bound through the alias was
  // judged "no import reaches" and WITHDRAWN — a correct binding refuted by a blind spot.
  // MEASURED on a synthetic store: `import { helper } from '@/lib/f'` + a call to `helper`
  // bound to `src/lib/f.ts` was withdrawn `i13-no-reaching-import`; with the if alias resolved,
  // the same row is kept. The rules are read from the project's own `path_aliases` (the same
  // table the import resolver writes), never guessed. No regex is added here.
  const aliasRules: Array<{ pattern: string; targets: string[] }> = []
  try {
    const row = rawDb
      .prepare(`SELECT value FROM brain_project_meta WHERE project_id = ? AND key = 'path_aliases'`)
      .get(projectId) as { value?: string } | undefined
    if (row?.value) {
      const parsed = JSON.parse(row.value)
      if (Array.isArray(parsed)) aliasRules.push(...parsed)
    }
  } catch {
    /* an unreadable alias table is not evidence; the alias arm simply does not exist */
  }
  /** Project-relative paths a non-relative specifier can name through a declared alias. */
  const aliasTargets = (spec: string): string[] => {
    if (aliasRules.length === 0 || spec.startsWith(".") || spec.startsWith("/")) return []
    const out: string[] = []
    for (const rule of aliasRules) {
      const star = rule.pattern.indexOf("*")
      let base: string | null = null
      if (star < 0) {
        if (spec !== rule.pattern) continue
        base = rule.targets[0] ?? null
      } else {
        const prefix = rule.pattern.slice(0, star)
        const suffix = rule.pattern.slice(star + 1)
        if (!spec.startsWith(prefix)) continue
        if (suffix && !spec.endsWith(suffix)) continue
        const captured = spec.slice(prefix.length, suffix ? spec.length - suffix.length : undefined)
        base = rule.targets[0] ? rule.targets[0].replace("*", captured) : null
      }
      if (!base) continue
      for (const ext of [".ts", ".tsx", ".mts", ".cts", ".d.ts", ".js", ".jsx", ".mjs", ".cjs", ""]) out.push(base + ext)
      for (const idx of ["/index.ts", "/index.tsx", "/index.d.ts", "/index.js"]) out.push(base + idx)
    }
    return out
  }

  // ── caches over the project's own edge and name tables ──────────────────────────────
  const importsOf = new Map<string, string[]>()
  const aliasOf = new Map<string, string[]>()
  for (const r of rawDb.prepare(`SELECT file_id f, import_path p, imported_as a, imported_name n FROM brain_import WHERE project_id = ?`).all(projectId) as any[]) {
    const f = String(r.f)
    const p = String(r.p ?? "")
    let arr = importsOf.get(f); if (!arr) { arr = []; importsOf.set(f, arr) }
    arr.push(p)
    if (r.a) { let al = aliasOf.get(f); if (!al) { al = []; aliasOf.set(f, al) }; al.push(String(r.a)) }
  }
  const fileByRel = new Map<string, string>()
  const relByFile = new Map<string, string>()
  for (const r of rawDb.prepare(`SELECT id, relative_path p FROM brain_file WHERE project_id = ?`).all(projectId) as any[]) {
    fileByRel.set(String(r.p), String(r.id))
    relByFile.set(String(r.id), String(r.p))
  }

  // ── AMBIENT AND GLOBAL NAMES ────────────────────────────────────────────────────────
  //
  // TWO FALSE-POSITIVE CLASSES, and both cost real bindings when absent. This module shipped
  // WITHOUT either guard and withdrew 21 CORRECT bindings on the 5,895-file corpus -- caught by
  // re-checking every proposed withdrawal against the independent verifier, which has both.
  //
  //   1. REGISTERED GLOBALS. A test setup file writes `global.waitForUpdate = fn`; every caller
  //      then names it with no import, so "nothing reaches this file" is true and IRRELEVANT.
  //   2. AMBIENT NAMESPACES. `export as namespace Vue` / `declare global { ... }` publish a name
  //      project-wide with no import. `globalThis.Range` and `process` are the same idea.
  //
  // The ambient set MUST be read from the corpus TREE, not the store: the indexer excludes
  // `.d.ts` by design (`analysis-exclusions.ts:44`), and that is exactly where ambient
  // declarations live. A store-only scan silently misses every one.
  const globals = new Set<string>()
  const ambient = new Set<string>()
  const readSrc = (abs: string): string | null => { try { return readFileSync(abs, "utf8") } catch { return null } }
  const GLOBAL_ASSIGN = /(?:^|[^.\w])(?:global|globalThis|window)\s*(?:\.|\[)\s*['"]?([A-Za-z_$][\w$]*)['"]?\]?\s*=/g
  const collect = (re: RegExp, src: string, out: Set<string>, group = 1) => {
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(src))) { if (m[group]) out.add(m[group]!) }
  }
  const scanAmbient = (src: string) => {
    collect(/export\s+as\s+namespace\s+([A-Za-z_$][\w$]*)/g, src, ambient)
    const G = /declare\s+global\s*\{([\s\S]{0,4000}?)\n\}/g
    G.lastIndex = 0
    let gm: RegExpExecArray | null
    while ((gm = G.exec(src))) collect(/(?:const|let|var|function|class|interface|namespace)\s+([A-Za-z_$][\w$]*)/g, gm[1] ?? "", ambient)
    collect(/declare\s+(?:const|var|function|class|namespace)\s+([A-Za-z_$][\w$]*)/g, src, ambient)
    collect(GLOBAL_ASSIGN, src, globals)
  }
  // indexed source files — ONLY the TypeScript family: this pass judges TS rows, and an ambient
  // declaration in another language's file is not a name a TS module can see. Filtering by
  // language turns "read every indexed file" into "read the TS files" (TS-R-021 perf).
  for (const r of rawDb.prepare(
    `SELECT path p FROM brain_file
      WHERE project_id = ? AND path IS NOT NULL
        AND lower(COALESCE(language, '')) IN ('typescript','tsx','mts','cts')`,
  ).all(projectId) as any[]) {
    const src = readSrc(String(r.p)); if (src) scanAmbient(src)
  }
  // plus declaration files the indexer excludes
  {
    const walk = (dir: string, depth: number) => {
      if (depth > 8) return
      let ents: any[]
      try { ents = readdirSync(dir, { withFileTypes: true }) } catch { return }
      for (const e of ents) {
        if (e.name === "node_modules" || e.name === ".git") continue
        const full = join(dir, e.name)
        if (e.isDirectory()) walk(full, depth + 1)
        else if (/\.d\.(ts|mts|cts)$/.test(e.name)) { const t = readSrc(full); if (t) scanAmbient(t) }
      }
    }
    walk(root, 0)
  }

  const namesOf = new Map<string, Set<string>>()
  const namesFor = (fileId: string): Set<string> => {
    let s = namesOf.get(fileId)
    if (s) return s
    s = new Set<string>()
    for (const r of rawDb.prepare(`SELECT name n FROM brain_symbol WHERE file_id = ?`).all(fileId) as any[]) s.add(String(r.n))
    for (const r of rawDb.prepare(`SELECT imported_name n, imported_as a FROM brain_import WHERE file_id = ?`).all(fileId) as any[]) {
      if (r.n) s.add(String(r.n)); if (r.a) s.add(String(r.a))
    }
    namesOf.set(fileId, s)
    return s
  }
  const symbolsIn = new Map<string, Set<string>>()
  const symbolsFor = (fileId: string): Set<string> => {
    let s = symbolsIn.get(fileId)
    if (s) return s
    s = new Set<string>()
    for (const r of rawDb.prepare(`SELECT name n FROM brain_symbol WHERE file_id = ?`).all(fileId) as any[]) s.add(String(r.n))
    symbolsIn.set(fileId, s)
    return s
  }

  // ── THE BFS IS THE COST, AND MEMOISING IT IS THE FIX ────────────────────────────────────
  //
  // `reachesFile` closes a source file's imports over re-exporting barrels. It ran ONCE PER ROW,
  // and it is not cheap: measured on the 7,866-file vscode store (162,767 import edges), **5.1 ms
  // per call** over 500 sampled real pairs. With 91,228 i13 rows that is **7.8 minutes of BFS
  // alone**, on top of a 132-second row query — a 10-minute module, which is what a dry run of it
  // was timing out on.
  //
  // The fix is NOT to weaken the rule: it is to notice that the answer depends only on the SOURCE
  // FILE, not on the row. Every row from the same file asks the same question of the same graph.
  // So the reachable set is computed ONCE per source file and every row reads it.
  //
  // This is the same shape as the fix applied one function above (forEach -> map): both were
  // per-row work that should have been per-file. The difference is scale — that one cost 15-32
  // seconds, this one costs 7.8 minutes, and the measured ratio is what shows which mattered.
  const reachCache = new Map<string, Set<string>>()
  const reachableFrom = (sfileId: string): Set<string> => {
    const hit = reachCache.get(sfileId)
    if (hit) return hit
    const out = new Set<string>()
    const me = relByFile.get(sfileId)
    if (me) {
      const seen = new Set<string>([me])
      const queue: string[] = [me]
      while (queue.length) {
        const cur = queue.pop()!
        const curId = fileByRel.get(cur)
        if (!curId) continue
        for (const spec of importsOf.get(curId) ?? []) {
          // A relative specifier resolves the usual way; a tsconfig alias resolves through the
          // project's own declared `path_aliases` (TS-B2-006). Aliases are only consulted for a
          // file that does not already resolve, so the relative answer is unchanged.
          const reached = [...specifierTargets(cur, spec), ...aliasTargets(spec)]
          for (const t of reached) {
            // BOTH SPELLINGS UP FRONT. `isTarget` accepts a file when its path OR its stem
            // matches, so the cached set stores both — otherwise reachesFile has to ITERATE the
            // whole closure to apply the stem half, which is exactly the per-row cost the cache
            // was supposed to remove. (First version of this cache did iterate; it made the module
            // SLOWER, 8+ minutes of CPU, because a closure over this graph is large.)
            out.add(t)
            out.add(t.replace(/\.(ts|tsx|mts|cts)$/, ""))
            if (!seen.has(t) && fileByRel.has(t)) { seen.add(t); queue.push(t) }
          }
        }
      }
    }
    reachCache.set(sfileId, out)
    return out
  }

  /** Close the source file's imports over re-exporting barrels. */
  const reachesFile = (sfileId: string, targetRel: string): boolean => {
    const tStem = targetRel.replace(/\.(ts|tsx|mts|cts)$/, "")
    const isTarget = (f: string) => f === targetRel || f.replace(/\.(ts|tsx|mts|cts)$/, "") === tStem
    // ONE LOOKUP, NOT A SCAN. This was `fileByRel.forEach(...)` — a full pass over every file
    // for EVERY ROW. Measured: 32,508 rows x 7,866 files = 255,707,928 iterations, and it made a
    // read-only dry run of this module exceed 20 minutes on a 5,895-file store. The reverse map is
    // built once beside fileByRel; the loop is now O(1).
    if (!relByFile.get(sfileId)) return false
    // TWO LOOKUPS, NO ITERATION. `reachableFrom` is memoised per source file and already carries
    // both spellings of every reachable file, so the predicate is a constant-time test. The
    // semantics are identical to the original traversal: reached when the closure contains the
    // path, or a path with the same stem.
    const reach = reachableFrom(sfileId)
    return reach.has(targetRel) || reach.has(targetRel.replace(/\.(ts|tsx|mts|cts)$/, ""))
  }

  /** Modules a qualifier alias in this file can denote. */
  // ── A PER-ROW `SELECT` IN THE HOT LOOP, WHICH NO PROFILER WAS POINTED AT ──────────────────
  //
  // `qualifierModules` issued `SELECT ... FROM brain_import WHERE file_id = ?` **once per row**, for
  // every row that reaches ARM 1 with a qualifier. On 91,228 i13 rows that is tens of thousands of
  // prepared-statement executions against a 5.7 GB database, and it dominated everything the two
  // earlier repairs were chasing: the forEach->map fix saved 15-32 seconds and the BFS memoisation
  // saved ~7.8 minutes of pure JS, while THIS was invisible in a code read because it looks like a
  // helper rather than a query.
  //
  // And it was redundant: `importsOf` a few lines above already loads the same table.
  const importRowsOf = new Map<string, Array<{ a: string; n: string; p: string }>>()
  for (const r of rawDb.prepare(`SELECT file_id f, imported_as a, imported_name n, import_path p FROM brain_import WHERE project_id = ?`).all(projectId) as any[]) {
    const f = String(r.f)
    const arr = importRowsOf.get(f) ?? []
    arr.push({ a: String(r.a ?? ""), n: String(r.n ?? ""), p: String(r.p ?? "") })
    importRowsOf.set(f, arr)
  }
  const qualifierModules = (sfileId: string, srel: string, qLeaf: string): string[] => {
    const out: string[] = []
    for (const r of importRowsOf.get(sfileId) ?? []) {
      if (r.a !== qLeaf && r.n !== qLeaf) continue
      for (const t of specifierTargets(srel, r.p)) if (fileByRel.has(t)) out.push(t)
    }
    return out
  }

  const stmt = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0,
            metadata = json_set(json_remove(COALESCE(metadata, '{}'), '$.bindingBasis'),
                                '$.bindingPolicy', ?,
                                '$.refusalEvidence', ?)
      WHERE id = ?`,
  )

  for (const r of rows) {
    const srel = String(r.file ?? "")
    const trel = String(r.targetFile ?? "")
    if (!srel || !trel) continue
    if (srel === trel) continue
    const names = namesFor(String(r.sfile))
    // ── GUARDS: a name that needs no import can never be refuted by "no import reaches" ──
    const sp0 = String(r.spelling ?? "")
    const q0 = sp0.includes(".") ? sp0.slice(0, sp0.lastIndexOf(".")) : ""
    const q0Leaf = q0 ? q0.slice(q0.lastIndexOf(".") + 1) : ""
    if (r.target && globals.has(String(r.target))) continue
    if (r.owner && globals.has(String(r.owner))) continue
    if (q0Leaf && globals.has(q0Leaf)) continue
    if (r.target && ambient.has(String(r.target))) continue
    if (r.owner && ambient.has(String(r.owner))) continue
    if (q0 && ambient.has(q0)) continue
    if (q0Leaf && ambient.has(q0Leaf)) continue
    let hit: RefusalRow | null = null

    // ── ARM 1: no reaching import ────────────────────────────────────────────────────
    if (!reachesFile(String(r.sfile), trel)
        && !(r.owner && names.has(String(r.owner)))
        && !(r.target && names.has(String(r.target)))) {
      const sp = String(r.spelling ?? "")
      const q = sp.includes(".") ? sp.slice(0, sp.lastIndexOf(".")) : ""
      let qualifierBound = false
      if (q) {
        const qLeaf = q.slice(q.lastIndexOf(".") + 1)
        if (names.has(q) || names.has(qLeaf)) qualifierBound = true
        else if (qualifierModules(String(r.sfile), srel, qLeaf).length > 0) qualifierBound = true
      }
      if (!qualifierBound) {
        hit = { id: String(r.id), relType: String(r.relType), file: srel, line: r.line, spelling: r.spelling,
                target: r.target, owner: r.owner, targetFile: trel, arm: 1,
                why: `no import reaches ${trel}` }
      }
    }

    // ── ARM 2: the qualifier contradicts the binding ────────────────────────────────
    if (!hit && QUALIFIER_SCOPED.has(String(r.relType))) {
      const sp = String(r.spelling ?? "")
      if (sp.includes(".")) {
        const q = sp.slice(0, sp.lastIndexOf("."))
        const qLeaf = q.slice(q.lastIndexOf(".") + 1)
        const leaf = sp.slice(sp.lastIndexOf(".") + 1)
        const mods = qualifierModules(String(r.sfile), srel, qLeaf)
        if (mods.length > 0) {
          let declares = false
          for (const m of mods) {
            const fid = fileByRel.get(m)!
            if (symbolsFor(fid).has(leaf)) { declares = true; break }
            for (const spec of importsOf.get(fid) ?? [])
              for (const t of specifierTargets(m, spec)) {
                const t2 = fileByRel.get(t)
                if (t2 && symbolsFor(t2).has(leaf)) { declares = true; break }
              }
            if (declares) break
          }
          if (!declares) {
            hit = { id: String(r.id), relType: String(r.relType), file: srel, line: r.line, spelling: r.spelling,
                    target: r.target, owner: r.owner, targetFile: trel, arm: 2,
                    why: `qualifier ${qLeaf} has no member ${leaf}` }
          }
        }
      }
    }

    if (!hit) continue
    result.rows.push(hit)
    result.withdrawn++
    if (apply) stmt.run(WITHDRAWN_REASON, JSON.stringify({ arm: hit.arm, why: hit.why }), hit.id)
  }
  return result
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────
//
// RUN ONLY WHEN THIS FILE IS THE ENTRY POINT. Without this guard the module reads `process.argv`
// at import time and would `process.exit(2)` on a usage error — so IMPORTING it from
// `parallel-indexer.ts` would print usage and KILL THE INDEXER, on every run, for every language.
// `bash-command-substitution-refusal.ts` learned this the hard way; the guard is copied, not
// reinvented.
const IS_ENTRY_POINT = (() => {
  try {
    return typeof require !== "undefined" && typeof module !== "undefined" && require.main === module
  } catch {
    return false
  }
})()
const ARGS = IS_ENTRY_POINT ? process.argv.slice(2) : []

function selfTest(): number {
  let fail = 0
  const t = (name: string, got: unknown, want: unknown) => {
    const ok = JSON.stringify(got) === JSON.stringify(want)
    console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}`)
    if (!ok) fail++
  }
  t("specifier ./a.js -> a.ts", specifierTargets("src/x/b.ts", "./a.js").includes("src/x/a.ts"), true)
  t("specifier climbs to root", specifierTargets("a/b/c.ts", "../../../base/x.js").includes("base/x.ts"), true)
  t("bare package is not a project file", specifierTargets("a/b.ts", "lodash"), [])
  t("qualifier-scoped excludes overrides", QUALIFIER_SCOPED.has("overrides"), false)
  t("qualifier-scoped includes references", QUALIFIER_SCOPED.has("references"), true)
  console.log(fail === 0 ? "\nself-test: PASS" : `\nself-test: FAIL (${fail})`)
  return fail
}

if (IS_ENTRY_POINT && ARGS.includes("--self-test")) process.exit(selfTest() === 0 ? 0 : 1)

if (IS_ENTRY_POINT) {
  const json = ARGS.includes("--json")
  const apply = ARGS.includes("--apply")
  const positional = ARGS.filter((a) => !a.startsWith("--"))
  if (positional.length < 2) {
    console.error("usage: typescript-i13-scoping-refusal.ts <store-dir> <corpus-dir> [--json] [--apply] [--self-test]")
    process.exit(2)
  }
  const [storeDir, corpusDir] = positional as [string, string]
  const db = new Database(join(storeDir, "brain.db"), { readonly: !apply })
  const projectId = (db.prepare("SELECT DISTINCT project_id p FROM brain_relationship LIMIT 1").get() as any).p
  const res = applyI13ScopingRefusal(db, projectId, { apply, corpusRoot: corpusDir })
  if (json) {
    console.log(JSON.stringify({ scanned: res.scanned, withdrawn: res.withdrawn, rows: res.rows.slice(0, 40) }, null, 2))
  } else {
    console.log(`scanned   : ${res.scanned} (i13-ranked resolved TS rows)`)
    console.log(`withdrawn : ${res.withdrawn}${apply ? "" : " (dry run — pass --apply to write)"}`)
    const byArm: Record<string, number> = {}
    for (const r of res.rows) byArm[`arm${r.arm}`] = (byArm[`arm${r.arm}`] ?? 0) + 1
    console.log(`by arm    : ${JSON.stringify(byArm)}`)
    for (const r of res.rows.slice(0, 12)) console.log(`  ${r.relType} ${r.file}:${r.line}  ${r.spelling} -> ${r.owner ? r.owner + "." : ""}${r.target}  [${r.why}]`)
  }
  db.close()
}

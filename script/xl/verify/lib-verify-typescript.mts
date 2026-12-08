/**
 * TYPESCRIPT "is RESOLVED actually CORRECT?" — the rules, separated from the runner so the
 * falsification harness exercises the SAME code the census uses.
 *
 * WHY NOT NAME-PRESENCE. A check for "is the target's name on the source line" passes 100% by
 * construction: a wrong-FILE binding necessarily has the name on the line. So this asks a
 * REACHABILITY question instead, which a wrong-file binding fails.
 */
import Database from "better-sqlite3"
import { readFileSync, readdirSync } from "node:fs"
import * as path from "node:path"

export type Verdict = "OK" | "WRONG" | "UNVERIFIABLE" | "NO_SOURCE"
export const TS_LANGS = new Set(["typescript", "tsx"])

export interface Ctx {
  db: Database.Database
  fileById: Map<string, { rel: string; abs: string; lang: string }>
  fileByRel: Map<string, string>
  reachCache: Map<string, Set<string>>
  namesCache: Map<string, Set<string>>
  globals: Set<string>
  ambient: Set<string>
  lineCache: Map<string, string[] | null>
}

export function makeCtx(db: Database.Database, root: string): Ctx {
  // root = the CORPUS directory, so ambient declarations in files the indexer EXCLUDES (.d.ts is
  // excluded by design) are still seen. Without a root, only indexed files can contribute.
  const fsRead = (abs: string): string | null => { try { return readFileSync(abs, "utf8") } catch { return null } }
  const fileById = new Map<string, { rel: string; abs: string; lang: string }>()
  const fileByRel = new Map<string, string>()
  for (const f of db.prepare("SELECT id, relative_path rel, path abs, language lang FROM brain_file").all() as any[]) {
    fileById.set(String(f.id), { rel: String(f.rel), abs: String(f.abs), lang: String(f.lang) })
    fileByRel.set(String(f.rel), String(f.id))
  }
  // GLOBALS. A test suite registers helper names on `global`/`globalThis`, so a caller legally
  // names them with NO import. Without this, every such row is a FALSE POSITIVE - and the lead's
  // rule #2 says a WRONG column containing false positives is worse than none.
  const globals = new Set<string>()
  const GLOBAL_ASSIGN = /(?:^|[^.\w])(?:global|globalThis|window)\s*(?:\.|\[)\s*['"]?([A-Za-z_$][\w$]*)['"]?\s*\]?\s*=/g
  for (const f of fileById.values()) {
    if (!/\.(ts|tsx|js|mjs|cjs)$/.test(f.rel)) continue
    let src: string
    try { src = readFileSync(f.abs, "utf8") } catch { continue }
    let m: RegExpExecArray | null
    while ((m = GLOBAL_ASSIGN.exec(src))) globals.add(m[1]!)
  }
  // AMBIENT NAMESPACES. `export as namespace Vue` / `declare global { ... }` publish a name that
  // needs no import anywhere in the project. Without this, a UMD test that writes `Vue.X` with no
  // import is a FALSE POSITIVE - and rule #2 forbids a WRONG column carrying those.
  const ambient = new Set<string>()
  const ambientSources: string[] = []
  for (const f of fileById.values()) {
    const src = fsRead(f.abs)
    if (src) ambientSources.push(src)
  }
  // ALSO walk the corpus for declaration files the indexer excludes.
  if (root) {
    const walk = (dir: string, depth: number) => {
      if (depth > 8) return
      let ents: any[]
      try { ents = readdirSync(dir, { withFileTypes: true }) } catch { return }
      for (const e of ents) {
        if (e.name === "node_modules" || e.name === ".git") continue
        const full = path.join(dir, e.name)
        if (e.isDirectory()) walk(full, depth + 1)
        else if (/\.d\.(ts|mts|cts)$/.test(e.name)) {
          const t = fsRead(full)
          if (t) ambientSources.push(t)
        }
      }
    }
    walk(root, 0)
  }
  for (const src of ambientSources) {
    if (/export\s+as\s+namespace\s+([A-Za-z_$][\w$]*)/.test(src)) {
      for (const m of src.matchAll(/export\s+as\s+namespace\s+([A-Za-z_$][\w$]*)/g)) ambient.add(m[1]!)
    }
    if (/declare\s+global\s*\{/.test(src)) {
      for (const m of src.matchAll(/declare\s+global\s*\{([\s\S]{0,4000}?)\n\}/g)) {
        for (const n of (m[1] ?? "").matchAll(/(?:const|let|var|function|class|interface|namespace)\s+([A-Za-z_$][\w$]*)/g)) ambient.add(n[1]!)
      }
    }
    if (/declare\s+(?:const|var|function|class|namespace)\s+([A-Za-z_$][\w$]*)/.test(src)) {
      for (const m of src.matchAll(/declare\s+(?:const|var|function|class|namespace)\s+([A-Za-z_$][\w$]*)/g)) ambient.add(m[1]!)
    }
  }
  return { db, fileById, fileByRel, reachCache: new Map(), namesCache: new Map(), globals, ambient, lineCache: new Map() }
}

/** TS writes `./a.js` for `a.ts`; resolve every spelling to relative_paths. */
export function specifierTargets(fromRel: string, spec: string): string[] {
  if (!spec.startsWith(".") && !spec.startsWith("/")) return []
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), spec))
  const stem = base.replace(/\.(js|jsx|mjs|cjs)$/, "")
  const out = new Set<string>()
  for (const ext of [".ts", ".tsx", ".mts", ".cts", ".d.ts", ""]) { out.add(stem + ext); out.add(base) }
  for (const ext of ["/index.ts", "/index.tsx", "/index.d.ts"]) out.add(stem + ext)
  return [...out]
}

export function reachableFiles(ctx: Ctx, fileId: string): Set<string> {
  const hit = ctx.reachCache.get(fileId)
  if (hit) return hit
  const me = ctx.fileById.get(fileId)
  const out = new Set<string>()
  if (me) {
    out.add(me.rel)
    const specs = ctx.db.prepare("SELECT import_path p FROM brain_import WHERE file_id = ?").all(fileId) as any[]
    for (const s of specs) for (const t of specifierTargets(me.rel, String(s.p ?? ""))) if (ctx.fileByRel.has(t)) out.add(t)
  }
  ctx.reachCache.set(fileId, out)
  return out
}

export function reachableNames(ctx: Ctx, fileId: string): Set<string> {
  const hit = ctx.namesCache.get(fileId)
  if (hit) return hit
  const out = new Set<string>()
  for (const r of ctx.db.prepare("SELECT name n FROM brain_symbol WHERE file_id = ?").all(fileId) as any[]) out.add(String(r.n))
  for (const r of ctx.db.prepare("SELECT imported_name n, imported_as a FROM brain_import WHERE file_id = ?").all(fileId) as any[]) {
    if (r.n) out.add(String(r.n)); if (r.a) out.add(String(r.a))
  }
  ctx.namesCache.set(fileId, out)
  return out
}

export function linesOf(ctx: Ctx, abs: string): string[] | null {
  if (ctx.lineCache.has(abs)) return ctx.lineCache.get(abs) ?? null
  let l: string[] | null
  try { l = readFileSync(abs, "utf8").split("\n") } catch { l = null }
  ctx.lineCache.set(abs, l); return l
}

export function verifyRow(ctx: Ctx, r: any): { verdict: Verdict; why: string } {
  const sFile = r.sfile ? ctx.fileById.get(String(r.sfile)) : null
  const tFile = r.tfile ? ctx.fileById.get(String(r.tfile)) : null
  if (!sFile) return { verdict: "NO_SOURCE", why: "source symbol unfiled" }
  if (!tFile) return { verdict: "NO_SOURCE", why: "target symbol unfiled" }
  const lines = linesOf(ctx, sFile.abs)
  const ln = Number(r.line ?? 0)
  if (!lines || ln < 1 || ln > lines.length) return { verdict: "NO_SOURCE", why: "no readable line" }

  const tname = String(r.tname ?? "")
  const oname = r.oname ? String(r.oname) : null

  // A GLOBAL helper needs no import at all; not decidable as wrong.
  if (ctx.globals.has(tname) || (oname && ctx.globals.has(oname))) return { verdict: "OK", why: "registered as a global" }
  // An AMBIENT namespace is nameable with no import anywhere (`export as namespace Vue`).
  if (ctx.ambient.has(tname) || (oname && ctx.ambient.has(oname))) return { verdict: "OK", why: `ambient namespace ${oname ?? tname}` }

  // A QUALIFIED spelling whose QUALIFIER is an ambient namespace (`Vue.ComponentOptions`) is
  // nameable with no import anywhere. Reading the qualifier off the row's own spelling is what
  // makes the UMD case decidable rather than guessed.
  const spelling = String(r.targetExternal ?? "")
  const qualifier = spelling.includes(".") ? spelling.slice(0, spelling.lastIndexOf(".")) : ""
  if (qualifier && ctx.ambient.has(qualifier)) return { verdict: "OK", why: `qualified by ambient ${qualifier}` }

  // Same file: correctness needs scope analysis, so never WRONG.
  if (sFile.rel === tFile.rel) return { verdict: "UNVERIFIABLE", why: "same-file binding" }

  // Cross-file. Can this file reach the target's declaration?
  if (reachableFiles(ctx, String(r.sfile)).has(tFile.rel)) return { verdict: "OK", why: "imports target file" }

  // AMBIENT / declaration-merge: a name the file already names (its own declaration or an import)
  // means the binding resolves inside the file's own scope, not to this remote declaration.
  const names = reachableNames(ctx, String(r.sfile))
  if (oname && names.has(oname)) return { verdict: "OK", why: `names owner ${oname}` }
  if (tname && names.has(tname)) return { verdict: "OK", why: `names ${tname}` }

  // Barrels: the file may import an index that re-exports the target's module.
  // Check every reachable project file for one that re-exports the target file's path.
  const tStem = tFile.rel.replace(/\.(ts|tsx|mts|cts)$/, "")
  for (const rf of reachableFiles(ctx, String(r.sfile))) {
    const mods = ctx.db.prepare("SELECT import_path p FROM brain_import WHERE file_id = ?").all(ctx.fileByRel.get(rf) ?? "") as any[]
    for (const m of mods) {
      const spec = String(m.p ?? "")
      for (const t of specifierTargets(rf, spec)) if (t === tFile.rel || t.replace(/\.(ts|tsx)$/, "") === tStem) {
        return { verdict: "OK", why: `reachable via barrel ${rf}` }
      }
    }
  }

  // A lib/ambient declaration has no project file; those are already external, not resolved rows.
  return { verdict: "WRONG", why: `no import reaches ${tFile.rel}` }
}

// validation/tools/bb_cross_language/work/profile-handler.ts
//
// Measures WHERE the wall clock goes in a real bb_cross_language call by wrapping
// the connection the HANDLER receives and timing every prepared statement it runs.
// No reimplementation: the shipped handler is invoked and every millisecond is
// attributed to the SQL statement that spent it.
//
// Read-only against the index: no statement the read path issues writes, and
// BB_NO_AUTO_REFRESH suppresses the auto-refresh path.
//
// Run: BB_NO_AUTO_REFRESH=1 npx tsx validation/tools/bb_cross_language/work/profile-handler.ts <dir> <symbol>
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..", "..")
const dir = process.argv[2] ?? "<corpus-root>/SampleApp"
const symbol = process.argv[3] ?? "dispose"
process.env.BB_NO_AUTO_REFRESH = "1"

const { getProjectId } = await import(join(ROOT, "src", "util", "project-id.ts"))
const { BrainDatabase } = await import(join(ROOT, "src", "brain", "database.ts"))
const toolModule = await import(join(ROOT, "src", "mcp", "tools", "bb_cross_language", "handler.ts"))
const handler = (toolModule as any).handler as (args: any, ctx: any) => Promise<any>

const projectId = getProjectId(dir)
const seen: Array<{ sql: string; ms: number }> = []

const wrap = (raw: any) => {
  const proxy: any = Object.create(
    raw,
    Object.getOwnPropertyDescriptors(
      Object.getPrototypeOf(raw) ?? {},
    ),
  )
  for (const k of Object.keys(raw)) if (!(k in proxy)) proxy[k] = (raw as any)[k]
  proxy.prepare = (sql: string) => {
    const stmt = raw.prepare(sql)
    const label = sql.replace(/\s+/g, " ").trim().slice(0, 110)
    const timed = (name: string) => {
      const fn = (stmt as any)[name]
      if (typeof fn !== "function") return undefined
      return (...a: any[]) => {
        const t = process.hrtime.bigint()
        const out = fn.apply(stmt, a)
        seen.push({ sql: label, ms: Number(process.hrtime.bigint() - t) / 1e6 })
        return out
      }
    }
    const bound: any = Object.create(stmt)
    for (const m of ["get", "all", "run"]) {
      const t = timed(m)
      if (t) bound[m] = t
    }
    return bound
  }
  return proxy
}

const spy = (BrainDatabase as any).getRawInstance
;(BrainDatabase as any).getRawInstance = async (pid: any) => wrap(await spy.call(BrainDatabase, pid))

const before = process.hrtime.bigint()
const out = await handler({ symbol }, { projectId })
const totalMs = Number(process.hrtime.bigint() - before) / 1e6

;(BrainDatabase as any).getRawInstance = spy

const bySql = new Map<string, { ms: number; n: number }>()
for (const s of seen) {
  const cur = bySql.get(s.sql) ?? { ms: 0, n: 0 }
  cur.ms += s.ms
  cur.n += 1
  bySql.set(s.sql, cur)
}
console.log(`symbol='${symbol}' project='${projectId.slice(0, 8)}' dir='${dir}'`)
console.log(`HANDLER TOTAL: ${totalMs.toFixed(0)} ms over ${seen.length} statement execution(s)\n`)
for (const [sql, v] of [...bySql.entries()].sort((a, b) => b[1].ms - a[1].ms)) {
  console.log(`${v.ms.toFixed(1).padStart(10)} ms  x${String(v.n).padStart(2)}  ${sql}`)
}
const text = out?.content?.[0]?.text ?? ""
try {
  const p = JSON.parse(text)
  console.log(`\nanswer: facts=${(p.facts ?? []).length} storedRowCount=${p.storedRowCount} copies=${p.copyCount} unmechanised=${p.unmechanisedBoundaryEdges}`)
} catch {
  console.log(`\nanswer (non-JSON): ${text.slice(0, 300)}`)
}

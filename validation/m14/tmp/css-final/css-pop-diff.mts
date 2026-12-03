/**
 * A POPULATION DIFF, not an argument: which css-family files does EACH discovery rule admit?
 *
 * The gate prints `corpus has 1295` and this probe's own walk prints 1252 over the same tree at
 * the same commit. Two instruments, two populations, one name — the shape that let fsharp close
 * EXACTLY on a wrong set. So the sets are enumerated and the DIFFERENCE is named.
 *
 * Reads no source and no language rule of its own: both sides call the ROUTER.
 */
import { readdirSync, statSync } from "node:fs"
import * as path from "node:path"
import { detectLanguageFromPath } from "../../../../src/ast/language-detection"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const EXTS = new Set(["css", "less", "sass"])
const CAP = 1024 * 1024

type R = { repo: string; rel: string; ext: string; size: number; why: string }
const all: R[] = []
for (const repo of readdirSync(CR).sort()) {
  const rd = path.join(CR, repo)
  let rs: any
  try { rs = statSync(rd) } catch { continue }
  if (!rs.isDirectory()) continue
  const stack: string[] = [rd]
  while (stack.length > 0) {
    const dir = stack.pop()!
    let ents: any[]
    try { ents = readdirSync(dir, { withFileTypes: true }) as any } catch { continue }
    for (const e of ents) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (e.name === "node_modules" || e.name === ".git") continue
        stack.push(p)
      } else if (e.isFile()) {
        let st: any
        try { st = statSync(p) } catch { continue }
        const rel = path.relative(rd, p)
        const b = rel.slice(rel.lastIndexOf("/") + 1)
        const dot = b.lastIndexOf(".")
        const ext = dot < 0 ? "" : b.slice(dot + 1).toLowerCase()
        if (!EXTS.has(ext)) continue
        all.push({ repo, rel, ext, size: st.size, why: "" })
      }
    }
  }
}
const overCap = all.filter((f) => f.size > CAP)
const under = all.filter((f) => f.size <= CAP)
const routed = under.filter((f) => detectLanguageFromPath(f.rel) === "css")
const routedOther = under.filter((f) => {
  const l = detectLanguageFromPath(f.rel)
  return l !== "css" && l !== null
})
const unrouted = under.filter((f) => detectLanguageFromPath(f.rel) === null)

const byExt = new Map<string, number>()
for (const f of all) byExt.set(f.ext, (byExt.get(f.ext) ?? 0) + 1)
const routeByExt = new Map<string, Map<string, number>>()
for (const f of under) {
  let m = routeByExt.get(f.ext)
  if (!m) routeByExt.set(f.ext, (m = new Map()))
  const l = String(detectLanguageFromPath(f.rel))
  m.set(l, (m.get(l) ?? 0) + 1)
}
console.log(`css population diff — same tree, same commit, two rules`)
console.log(`files on disk by extension: ${[...byExt].map(([k, v]) => `${k}=${v}`).join(" · ")}  total=${all.length}`)
console.log(`over the ${CAP / 1024 / 1024} MB cap: ${overCap.length}${overCap.length ? " — " + overCap.map((f) => `${f.repo}/${f.rel}`).join(", ") : ""}`)
console.log(``)
console.log(`ROUTER routes to "css":            ${routed.length}`)
for (const [e, m] of routeByExt) console.log(`  .${e.padEnd(5)} ${[...m].map(([l, n]) => `${l}=${n}`).join(" · ")}`)
if (routedOther.length) console.log(`routed to a DIFFERENT language: ${routedOther.length} — ` + routedOther.slice(0, 10).map((f) => `.${f.ext} -> ${detectLanguageFromPath(f.rel)} (${f.repo}/${f.rel})`).join(" · "))
if (unrouted.length) console.log(`UNROUTED (null): ${unrouted.length} — ` + unrouted.slice(0, 10).map((f) => `${f.repo}/${f.rel}`).join(" · "))

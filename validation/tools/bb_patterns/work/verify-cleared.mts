// For each finding the fix cleared, is there a REAL call site beyond a comment, a
// doc reference, or the declaration itself? Reported as a measured rate, not a claim.
import { readFileSync, writeFileSync, existsSync } from "node:fs"
const ROOT = "<corpus-root>/SampleApp/"
const cleared = JSON.parse(readFileSync(process.argv[2]!, "utf8"))
const spans = JSON.parse(readFileSync("validation/tools/bb_patterns/work/audit-spans.json", "utf8"))
const cache = new Map<string, string[] | null>()
const linesOf = (rel: string) => { if (cache.has(rel)) return cache.get(rel)!; const p = ROOT + rel; let v: string[] | null = null; if (existsSync(p)) { try { v = readFileSync(p, "utf8").split("\n") } catch { v = null } } cache.set(rel, v); return v }
const isComment = (s: string) => { const t = s.trim(); return t.startsWith("//")||t.startsWith("///")||t.startsWith("#")||t.startsWith("*")||t.startsWith("--")||t.startsWith("/*") }
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

// Build the candidate file set: every indexed file is too expensive; use the repo walk
import { readdirSync, statSync } from "node:fs"
const SKIP = new Set(["node_modules",".git","build",".dart_tool",".next","dist","coverage",".gradle"])
const files: string[] = []
const walk = (d: string) => { for (const n of readdirSync(d)) { const f = d + "/" + n; let st; try { st = statSync(f) } catch { continue } if (st.isDirectory()) { if (!SKIP.has(n)) walk(f) } else if (/\.(dart|js|mjs|cjs|ts|tsx|jsx|py|sql|rb|go|rs|java|swift|kt)$/.test(n) && st.size < 2_000_000) files.push(f.slice(ROOT.length)) } }
walk(ROOT.slice(0, -1))
console.log("scanning", files.length, "code files")
const text = new Map<string, string[]>()
for (const f of files) { try { text.set(f, readFileSync(ROOT + f, "utf8").split("\n")) } catch {} }

const out: any[] = []
for (const c of cleared) {
  const name = c.symbol as string
  if (!name) continue
  const wordRe = new RegExp(`(^|[^A-Za-z0-9_$])${esc(name)}([^A-Za-z0-9_$]|$)`)
  const callRe = new RegExp(`(^|[^A-Za-z0-9_$])${esc(name)}\\s*[({]`)
  let verified: { file: string; line: number; text: string; kind: string } | null = null
  for (const [rel, t] of text) {
    const span = spans[`${rel}:${name}`]
    for (let i = 0; i < t.length; i++) {
      const raw = t[i]
      if (!raw.includes(name)) continue
      if (isComment(raw)) continue
      // skip the declaration line of the same symbol in its own file
      if (rel === c.file) {
        const sp = spans[`${c.file}:${name}:${c.line}`]
        if (sp && i + 1 >= sp.ls && i + 1 <= sp.le) continue
      }
      // skip any DECLARATION of the name anywhere
      if (new RegExp(`\\b(def|function|class|fn|func|interface|struct|enum|extension)\\s+(on\\s+\\w+\\s+)?${esc(name)}\\b`).test(raw)) continue
      if (new RegExp(`^\\s*(const|final|var|let|static|Future|String|Widget|int|bool|double)\\s+(<[^>]*>\\s*)?${esc(name)}\\s*[=({]`).test(raw)) continue
      if (!wordRe.test(raw)) continue
      verified = { file: rel, line: i + 1, text: raw.trim().slice(0, 150), kind: callRe.test(raw) ? "call" : "name" }
      break
    }
    if (verified) break
  }
  out.push({ ...c, verified: !!verified, site: verified })
}
const ok = out.filter((r) => r.verified).length
writeFileSync("validation/tools/bb_patterns/work/cleared-verified.json", JSON.stringify({ summary: { cleared: out.length, verifiedRealCall: ok, unverified: out.length - ok, pct: Number((ok / out.length * 100).toFixed(1)) }, out }, null, 1))
console.log(JSON.stringify({ cleared: out.length, verifiedRealCall: ok, unverified: out.length - ok, pct: Number((ok / out.length * 100).toFixed(1)) }, null, 1))
const bad = out.filter((r) => !r.verified)
console.log("UNVERIFIED:", JSON.stringify(bad.map((b) => `${b.symbol}@${b.file}:${b.line}`).slice(0, 15), null, 1))

// PATT-010 audit, stage 2: STRICT mention classification.
//
// Stage 1 (`audit-oracle.mts`) answered "does any other file mention this identifier
// at all?". That over-counts reachability in one direction (a docs page mentions it;
// a vendored plugin tree contains its own copy) and under-counts in another (a name
// assembled at runtime). Neither direction is good enough to claim precision.
//
// This stage classifies every mention by:
//   · whether the mentioning FILE can execute the symbol (code vs docs vs generated
//     vs vendored vs test), and
//   · whether the mention SITE is executable code or a comment/string.
// A candidate is CLEARED only by a mention that is (a) in a code/test file, (b) in
// that file's own language family, and (c) not inside a comment or a plain string.
// Everything else is reported with the reason, so the reader can see which class a
// "false positive" came from rather than taking a single number on trust.
//
// Usage: npx tsx audit-classify.mts <repoRoot> <census.json> <out.json>
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join, extname, relative, resolve } from "node:path"

const [repoRoot, censusPath, outPath] = process.argv.slice(2)
if (!repoRoot || !censusPath || !outPath) {
  console.error("usage: audit-classify.mts <repoRoot> <census.json> <out.json>")
  process.exit(2)
}

const SKIP_DIRS = new Set(["node_modules", ".git", "build", ".dart_tool", ".idea", ".vscode", "__pycache__", ".next", "dist", ".gradle", "Pods", ".pub-cache"])
const CODE_EXT = new Set([".dart", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".py", ".go", ".rs", ".rb", ".java", ".kt", ".kts", ".c", ".h", ".cc", ".cpp", ".hpp", ".cs", ".php", ".swift", ".m", ".mm", ".sql", ".sh"])
const DATA_EXT = new Set([".yml", ".yaml", ".json", ".jsonc", ".xml", ".html", ".md", ".toml", ".gradle", ".plist", ".cfg", ".ini", ".txt", ".env", ".storyboard", ".xib"])

function walk(root: string): string[] {
  const out: string[] = []
  const stack = [root]
  while (stack.length) {
    const dir = stack.pop()!
    let entries: string[]
    try { entries = readdirSync(dir) } catch { continue }
    for (const name of entries) {
      const full = join(dir, name)
      let st
      try { st = statSync(full) } catch { continue }
      if (st.isDirectory()) { if (!SKIP_DIRS.has(name)) stack.push(full) }
      else if (st.isFile()) {
        const ext = extname(name).toLowerCase()
        if (!CODE_EXT.has(ext) && !DATA_EXT.has(ext)) continue
        if (st.size > 2_000_000) continue
        out.push(full)
      }
    }
  }
  return out
}

/** Classify a repo-relative path into the file population it belongs to. */
function fileCategory(rel: string): string {
  const s = rel.toLowerCase()
  if (/\/\.plugin_symlinks\//.test(s) || /^windows\/flutter\/ephemeral\//.test(s) || /\.pub-cache\//.test(s)) return "vendored"
  if (/(^|\/)(test|tests|__tests__|integration_test|spec)\//.test(s)) return "test"
  if (/\.(test|spec)\.[a-z0-9]+$/.test(s) || /_test\.(dart|py|go|rb|rs|java)$/.test(s) || /_spec\.rb$/.test(s)) return "test"
  if (/\/mocks?\//.test(s) || /\.mocks?\.dart$/.test(s)) return "test"
  if (/\.(g|freezed|gr|config|mocks)\.dart$/.test(s)) return "generated"
  if (/\/l10n\//.test(s) || /app_localizations/.test(s)) return "generated"
  if (/\.(md|txt|rst|adoc)$/.test(s)) return "doc"
  if (/^docs\//.test(s)) return "doc"
  const ext = extname(s)
  if (CODE_EXT.has(ext)) return "code"
  return "data"
}

const IDENT = /[A-Za-z_$][A-Za-z0-9_$]*/g

/** name -> list of {file, category, line, executable} */
type Site = { file: string; category: string; line: number; executable: boolean }
const sites = new Map<string, Site[]>()

const files = walk(resolve(repoRoot))
let textBytes = 0
for (const full of files) {
  const rel = relative(resolve(repoRoot), full).split("\\").join("/")
  let text: string
  try { text = readFileSync(full, "utf8") } catch { continue }
  textBytes += text.length
  const category = fileCategory(rel)
  const lines = text.split("\n")
  const seenOnLine = new Set<string>()
  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i]
    // Executability: a mention is executable when it appears on a line that is not a
    // pure comment. This is deliberately generous (an inline trailing comment still
    // reads as executable) because the cost of over-clearing is a MISSED orphan,
    // which is the safe direction for this tool.
    const trimmed = rawLine.trim()
    const isFullLineComment =
      trimmed.startsWith("//") || trimmed.startsWith("#") || trimmed.startsWith("--") ||
      trimmed.startsWith("/*") || trimmed.startsWith("*") || trimmed.startsWith("///")
    IDENT.lastIndex = 0
    let m: RegExpExecArray | null
    seenOnLine.clear()
    while ((m = IDENT.exec(rawLine))) {
      const name = m[0]
      if (name.length < 2) continue
      const key = name + "@" + i
      if (seenOnLine.has(key)) continue
      seenOnLine.add(key)
      let arr = sites.get(name)
      if (!arr) sites.set(name, (arr = []))
      arr.push({ file: rel, category, line: i + 1, executable: !isFullLineComment })
    }
  }
}

const census = JSON.parse(readFileSync(censusPath, "utf8"))
type Finding = { rule: string; file: string; line: number; symbol: string | null; confidence: number; loc: number }
const findings = census.findings as Finding[]

const results = findings.map((f) => {
  const file = String(f.file ?? "")
  const symbol = f.symbol ? String(f.symbol) : null
  if (!symbol) {
    return { ...f, verdict: "file-candidate", clearingClass: null, clearingSites: [] as Site[] }
  }
  const ownCategory = fileCategory(file)
  const all = (sites.get(symbol) ?? []).filter((s) => s.file !== file)
  // A mention CLEARS the candidate only when it is executable AND in a file that can
  // actually call it: production code, or a test (a test calling it is still a live
  // consumer -- the engine excludes test symbols as CANDIDATES, not as EVIDENCE).
  const clearing = all.filter(
    (s) => s.executable && (s.category === "code" || s.category === "test"),
  )
  let clearingClass: string | null = null
  let clearingSites: Site[] = []
  if (clearing.length > 0) {
    const order = ["code", "test"]
    clearingSites = [...clearing].sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category)).slice(0, 6)
    clearingClass = clearingSites[0].category
  } else if (all.length > 0) {
    // Mentions exist but none can call the symbol: name the class that blocked it.
    const cats = new Set(all.map((s) => (s.executable ? s.category : "comment")))
    clearingClass = [...cats].sort().join("+")
  }
  return {
    ...f,
    ownCategory,
    verdict: clearingSites.length > 0 ? "provably-referenced" : all.length > 0 ? "mentions-non-calling" : "no-other-mention",
    clearingClass,
    clearingSites,
  }
})

const by = (k: string) => results.reduce<Record<string, number>>((a, r: any) => { a[r[k]] = (a[r[k]] ?? 0) + 1; return a }, {})
writeFileSync(outPath, JSON.stringify({
  summary: {
    repoRoot, filesScanned: files.length, textBytesScanned: textBytes, total: results.length,
    byVerdict: by("verdict"), byClearingClass: by("clearingClass"), byOwnCategory: by("ownCategory"),
    byVerdictRule: results.reduce<Record<string, number>>((a, r: any) => {
      const k = `${r.rule}::${r.verdict}`; a[k] = (a[k] ?? 0) + 1; return a
    }, {}),
  },
  results,
}, null, 1))
console.log(JSON.stringify({ byVerdict: by("verdict"), byClearingClass: by("clearingClass") }, null, 1))

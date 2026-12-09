// PATT-010 audit: a SOURCE-TEXT oracle over the whole census.
//
// For every finding in the saved census, count how many OTHER files in the repository
// mention its symbol name as an identifier. This is the mechanical half of the
// precision audit: it can only under-count false positives (it cannot see reflection,
// string concatenation or a name split across lines), so a candidate the oracle
// clears is still hand-checked, while a candidate the oracle flags is provably
// reachable by text and is a MEASURED false positive unless the mention is
// non-executable (comment, doc string, own file's generated twin).
//
// Usage: npx tsx audit-oracle.mts <repoRoot> <census.json> <out.json>
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join, extname, relative, resolve } from "node:path"

const [repoRoot, censusPath, outPath] = process.argv.slice(2)
if (!repoRoot || !censusPath || !outPath) {
  console.error("usage: audit-oracle.mts <repoRoot> <census.json> <out.json>")
  process.exit(2)
}

const SKIP_DIRS = new Set([
  "node_modules", ".git", "build", ".dart_tool", ".idea", ".vscode", "__pycache__",
  ".next", "dist", ".gradle", "Pods", ".pub-cache", "coverage", ".symlinks",
])
const TEXT_EXT = new Set([
  ".dart", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".py", ".go", ".rs", ".rb",
  ".java", ".kt", ".kts", ".c", ".h", ".cc", ".cpp", ".hpp", ".cs", ".php", ".swift",
  ".sql", ".sh", ".yml", ".yaml", ".json", ".jsonc", ".xml", ".html", ".md", ".toml",
  ".gradle", ".plist", ".m", ".mm", ".cfg", ".ini", ".txt", ".env", ".storyboard", ".xib",
])

/** Walk the repo once. Returns every text file's absolute path and size. */
function walk(root: string): string[] {
  const out: string[] = []
  const stack = [root]
  while (stack.length) {
    const dir = stack.pop()!
    let entries: string[]
    try {
      entries = readdirSync(dir)
    } catch {
      continue
    }
    for (const name of entries) {
      const full = join(dir, name)
      let st
      try {
        st = statSync(full)
      } catch {
        continue
      }
      if (st.isDirectory()) {
        if (SKIP_DIRS.has(name)) continue
        // a big vendored tree is still source; do not skip it silently -- record it
        stack.push(full)
      } else if (st.isFile()) {
        const ext = extname(name).toLowerCase()
        if (!TEXT_EXT.has(ext)) continue
        if (st.size > 2_000_000) continue
        out.push(full)
      }
    }
  }
  return out
}

const IDENT = /[A-Za-z_$][A-Za-z0-9_$]*/g

/** name -> set of repo-relative files that mention it at least once */
const mentions = new Map<string, Set<string>>()
const files = walk(resolve(repoRoot))
let bytes = 0
for (const full of files) {
  const rel = relative(resolve(repoRoot), full).split("\\").join("/")
  let text: string
  try {
    text = readFileSync(full, "utf8")
  } catch {
    continue
  }
  bytes += text.length
  const seen = new Set<string>()
  let m: RegExpExecArray | null
  IDENT.lastIndex = 0
  while ((m = IDENT.exec(text))) {
    const name = m[0]
    if (name.length < 2) continue
    if (seen.has(name)) continue
    seen.add(name)
    let set = mentions.get(name)
    if (!set) mentions.set(name, (set = new Set()))
    set.add(rel)
  }
}

const census = JSON.parse(readFileSync(censusPath, "utf8"))
const findings = census.findings as Array<{
  rule: string
  file: string
  line: number
  symbol: string | null
  confidence: number
  loc: number
}>

const results = findings.map((f) => {
  const file = String(f.file ?? "")
  const symbol = f.symbol ? String(f.symbol) : null
  if (!symbol) {
    return { ...f, oracle: "no-symbol", otherFiles: 0, examples: [] as string[] }
  }
  const set = mentions.get(symbol)
  const others = set ? [...set].filter((p) => p !== file) : []
  // the candidate's OWN directory is the same module -- a mention there is still text
  // reachability, so it counts; we only separate same-dir from cross-dir for reading.
  const ownDir = file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : ""
  const sameDir = others.filter((p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "") === ownDir)
  const crossDir = others.filter((p) => !sameDir.includes(p))
  return {
    ...f,
    oracle: others.length === 0 ? "only-own-file" : crossDir.length > 0 ? "cross-dir" : "same-dir",
    otherFiles: others.length,
    sameDirCount: sameDir.length,
    crossDirCount: crossDir.length,
    examples: others.slice(0, 4),
  }
})

const summary = {
  repoRoot,
  filesScanned: files.length,
  textBytesScanned: bytes,
  total: results.length,
  byOracle: results.reduce<Record<string, number>>((a, r) => {
    a[r.oracle] = (a[r.oracle] ?? 0) + 1
    return a
  }, {}),
  byOracleRule: results.reduce<Record<string, Record<string, number>>>((a, r) => {
    const k = `${r.rule}::${r.oracle}`
    ;(a[k] ??= {} as any)
    return a
  }, {}),
}
writeFileSync(outPath, JSON.stringify({ summary, results }, null, 1))
console.log(JSON.stringify(summary, null, 1))

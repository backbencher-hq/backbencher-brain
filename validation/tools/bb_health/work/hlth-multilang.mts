// SYNTAX-ERROR ATTRIBUTION ACROSS LANGUAGES.
//
// The SYNTAX_ERRORS line groups by language lane, and that attribution is the
// whole point of the grouping: `.less` on the CSS grammar needs a different fix
// from a `.ts` file that genuinely fails to parse. This fixture plants a KNOWN
// number of broken files per language and checks the report's per-language
// counts against the database — attribution must be exact, and the total must
// equal the census.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { Database } from "bun:sqlite"
import { getProjectId } from "../../../../src/util/project-id"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"
import { BrainDatabase } from "../../../../src/brain/database"
import { getUnifiedHealth } from "../../../../src/intelligence/health/health-provider"

const root = mkdtempSync(path.join(tmpdir(), "bb-ml-"))
const files: Array<[string, string]> = [
  // ── valid, one per language: these must NOT be counted ──
  ["src/good.rs", "fn main() { println!(\"hi\"); }\n"],
  ["src/good.rb", "def greet\n  puts 'hi'\nend\n"],
  ["src/Good.java", "public class Good { public static void main(String[] a) { } }\n"],
  ["src/good.c", "int main(void) { return 0; }\n"],
  ["src/good.cpp", "int main() { return 0; }\n"],
  // ── broken, one per language: exactly these must be counted, once each ──
  ["src/bad.rs", "fn main( { this is not rust\n"],
  ["src/bad.rb", "def broken(\n  # unterminated\n"],
  ["src/Bad.java", "public class Bad { void f( { }\n"],
  ["src/bad.c", "int main(void) { if (\n"],
  ["src/bad.cpp", "int main() { for(;; { }\n"],
]
for (const [rel, body] of files) {
  const abs = path.join(root, rel)
  mkdirSync(path.dirname(abs), { recursive: true })
  writeFileSync(abs, body)
}
const pid = getProjectId(root)
await indexProjectParallel(pid as any, root, {})

const r: any = await getUnifiedHealth(pid, root, {})
const dbPath = BrainDatabase.getDbPath(pid as any)
const db = new Database(dbPath, { readonly: true })
// the DB census, per language, over the FLAGGED population only
const dbByLang = db.query("SELECT language, COUNT(*) n FROM brain_file WHERE project_id=? AND COALESCE(has_syntax_errors,0)=1 GROUP BY language ORDER BY language").all(pid) as any[]
const dbTotal = db.query("SELECT COUNT(*) n FROM brain_file WHERE project_id=? AND COALESCE(has_syntax_errors,0)=1").get(pid) as any

// the report's own attribution, parsed back out of the warning
const warn = r.warnings.find((w: any) => w.code === "SYNTAX_ERRORS")
const message: string = warn?.message ?? ""
const attrPart = (message.match(/\(([^)]*)\)/) ?? [])[1] ?? ""
const reportByLang: Record<string, number> = {}
for (const part of attrPart.split(",").map((s) => s.trim()).filter(Boolean)) {
  const m = part.match(/^(.+?):\s*(\d+)$/)
  if (m) reportByLang[m[1].trim()] = Number(m[2])
}

const out = {
  inputBrokenFiles: files.filter(([p]) => /\/(bad|Bad)\./.test(p)).map(([p]) => p),
  inputValidFiles: files.filter(([p]) => /\/(good|Good)\./.test(p)).map(([p]) => p),
  reportSyntaxErrors: r.counts.syntaxErrors,
  dbSyntaxErrors: dbTotal.n,
  totalAgrees: r.counts.syntaxErrors === dbTotal.n,
  reportByLang,
  dbByLang: Object.fromEntries(dbByLang.map((x: any) => [x.language, x.n])),
  attributionAgrees: (() => {
    const a = reportByLang, b = Object.fromEntries(dbByLang.map((x: any) => [x.language, x.n]))
    const keys = new Set([...Object.keys(a), ...Object.keys(b)])
    for (const k of keys) if ((a[k] ?? 0) !== (b[k] ?? 0)) return false
    return true
  })(),
  syntaxErrorFilesFromData: r.counts.syntaxErrorFiles,
  message: message.slice(0, 300),
}
writeFileSync(path.resolve("validation/tools/bb_health/evidence/hlth-multilang.json"), JSON.stringify(out, null, 1))
rmSync(path.dirname(dbPath), { recursive: true, force: true })
rmSync(root, { recursive: true, force: true })
process.exit(0)

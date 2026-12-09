import { matchSymbol } from "../../../../src/intelligence/security/rebuild/matcher"
import { specForLanguage } from "../../../../src/intelligence/security/rebuild/specs/index"
import { firstCallArgument } from "../../../../src/intelligence/security/rebuild/matcher"
const src = `function buildDatabase(pool) {\n  for (const migration of MIGRATIONS) {\n    await pool.query(fs.readFileSync(migration, 'utf8'));\n  }\n}\n`
const spec = specForLanguage("javascript")!
const m: any = matchSymbol(spec, src, {})
const src0: any = m.sources.find((s: any) => s.ruleId === "javascript.source.file-read")
console.log("source:", JSON.stringify(src0?.text), "chars", src0?.charStart, src0?.charEnd)
const arg = firstCallArgument(m.masked, m.source, src0.charStart, src0.charEnd)
console.log("firstCallArgument:", JSON.stringify(arg))
console.log("masked window:", JSON.stringify(m.masked.slice(src0.charStart, src0.charEnd + 30)))
process.exit(0)

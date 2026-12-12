// WHY the SEC-004 guard clears two of the four current sql-client leads and not
// the other two. The guard is not a black box: it resolves the sink argument
// through `resolveIdentifier`, and the answer depends on WHICH declaration that
// resolver can see. This probe prints each hop so the difference is a fact.
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { resolveModuleLevelExpression } from "../../../../src/intelligence/security/rebuild/flow"

const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixture-real")

const CASES: Array<{ file: string; pathConst: string; callVariable: string; readLine: number }> = [
  { file: "_dev/m95_3005_postgres_proof.js", pathConst: "MIGRATION_3005", callVariable: "predicateSource", readLine: 1226 },
  { file: "_dev/m95_3007_postgres_proof.js", pathConst: "VERIFY_SQL", callVariable: "verifySql", readLine: 456 },
  { file: "_dev/m95_3011_postgres_proof.js", pathConst: "MIGRATION_FILE", callVariable: "migrationSql", readLine: 235 },
  { file: "_dev/m95_3025_postgres_proof.js", pathConst: "SCHEMA_SQL", callVariable: "schemaText", readLine: 259 },
]

for (const c of CASES) {
  const file = path.join(FIXTURE, c.file)
  const text = readFileSync(file, "utf8")
  const lines = text.split("\n")
  console.log(`=== ${c.file}`)
  console.log(`  read site      L${c.readLine}: ${(lines[c.readLine - 1] ?? "").trim()}`)

  const resolvedConst = resolveModuleLevelExpression(text, c.pathConst)
  console.log(`  resolveModuleLevelExpression("${c.pathConst}") ->`)
  console.log(`    ${resolvedConst === null ? "NULL" : JSON.stringify(resolvedConst.replace(/\s+/g, " ").slice(0, 180))}`)

  // Does the guard see a repo anchor inside it?
  if (resolvedConst !== null) {
    const anchorKnown = /__dirname|__filename|process\.cwd\(\)/.test(resolvedConst)
    console.log(`    contains a direct anchor (__dirname/__filename/cwd): ${anchorKnown}`)
  }
  const repoRoot = resolveModuleLevelExpression(text, "REPO_ROOT")
  const root = resolveModuleLevelExpression(text, "ROOT")
  console.log(`  resolveModuleLevelExpression("REPO_ROOT") -> ${repoRoot === null ? "NULL" : JSON.stringify(repoRoot.replace(/\s+/g, " "))}`)
  console.log(`  resolveModuleLevelExpression("ROOT")     -> ${root === null ? "NULL" : JSON.stringify(root.replace(/\s+/g, " "))}`)
  console.log("")
}

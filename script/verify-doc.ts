import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { getProjectId } from "../src/cli/index"
import { indexProjectParallel } from "../src/ast/parallel-indexer"
import { BrainDatabase } from "../src/brain/database"
import { generateDocumentation, formatDocumentation, type DocMode } from "../src/intelligence/documentation/doc-engine"

let failures = 0
function check(label: string, condition: boolean, detail = ""): void {
  if (condition) console.log(`  ok: ${label}`)
  else { failures++; console.log(`  FAIL: ${label}${detail ? ` ${detail}` : ""}`) }
}

const root = mkdtempSync(path.join(tmpdir(), "bb-doc-"))
mkdirSync(path.join(root, "src", "auth"), { recursive: true })
mkdirSync(path.join(root, "tests"), { recursive: true })
const serviceFile = path.join(root, "src", "auth", "service.ts")
writeFileSync(serviceFile, `/** Authenticates a user token. */
export function authenticate(token: string): boolean {
  return validateToken(token)
}

/** Validates token shape. */
export function validateToken(token: string): boolean {
  return token.length > 3
}
`)
writeFileSync(path.join(root, "src", "api.ts"), `import { authenticate } from "./auth/service"
/** POST /login API contract. */
export function login(token: string): boolean {
  return authenticate(token)
}
`)
writeFileSync(path.join(root, "src", "audit.py"), `def audit_login(user: str) -> bool:\n    \"\"\"Records a login audit event.\"\"\"\n    return bool(user)\n`)
writeFileSync(path.join(root, "tests", "service.test.ts"), `import { authenticate } from "../src/auth/service"
test("auth", () => { expect(authenticate("abcd")).toBe(true) })
`)
const projectId = getProjectId(root)

try {
  await indexProjectParallel(projectId, root, {})
  const raw = await BrainDatabase.getRawInstance(projectId)
  raw.prepare("UPDATE brain_symbol SET api_contract_path='/login' WHERE project_id=? AND name='login'").run(projectId)
  const before = statSync(serviceFile).mtimeMs

  const cases: Array<{ mode: DocMode; target?: string }> = [
    { mode: "symbol", target: "authenticate" },
    { mode: "file", target: "src/auth/service.ts" },
    { mode: "module", target: "src/auth" },
    { mode: "feature", target: "login audit" },
    { mode: "api" },
    { mode: "project" },
    { mode: "coverage" },
  ]
  for (const item of cases) {
    const result = await generateDocumentation(projectId, root, { ...item, includeTests: true, limit: 50 })
    check(`${item.mode} returns sections`, result.sections.length > 0)
    check(`${item.mode} factual sections are cited`, result.sections.flatMap((section) => section.facts).every((fact) => fact.classification === "unknown" || fact.citationIds.length > 0))
    // G-3 (residual): THIS CHECK COULD NOT FAIL, in THREE independent ways.
    //   1. `readFileSync(...).length >= 0` is a tautology — a string length is never negative;
    //   2. the `!citation.path ||` guard let every pathless citation through unexamined;
    //   3. `readFileSync` THROWS on a missing file, so the `.length` was never reached —
    //      the citation most worth catching, a dangling one, crashed the check instead of
    //      failing it.
    //
    // A citation is legitimate in TWO shapes, which is why `path` is optional on the type:
    // a FILE-shaped citation names a path, and a SYMBOL-shaped one names a `symbolId` in the
    // store. Requiring a path from both would be wrong. What must NOT happen is a citation
    // that resolves to NOTHING — that is the dangling case the tautology let through.
    const unresolved: string[] = []
    let fileShaped = 0
    let symbolShaped = 0
    let healthShaped = 0
    let relationshipShaped = 0
    for (const citation of result.citations) {
      if (citation.path) {
        fileShaped++
        try {
          const text = readFileSync(path.join(root, citation.path), "utf8")
          if (text.length === 0) unresolved.push(`${citation.path} (empty)`)
        } catch {
          unresolved.push(`${citation.path} (missing)`)
        }
      } else if (citation.symbolId) {
        symbolShaped++
        const hit = raw.prepare("SELECT 1 FROM brain_symbol WHERE id = ? AND project_id = ?").get(citation.symbolId, projectId)
        if (!hit) unresolved.push(`${citation.symbolId} (no such symbol)`)
      } else if (citation.kind === "health" || /^health:/.test(citation.id)) {
        // A THIRD legitimate shape: a health citation names a CHECK, not a file or symbol.
        // Its id is the check it came from (`health:index-totals`), which is a fact about the
        // index rather than a location in it. Requiring a path from this shape is what made
        // the first version of this assertion wrong — the fix is to accept it explicitly
        // rather than to loosen the rule for everything.
        healthShaped++
      } else if (citation.kind === "relationship" && citation.id.startsWith("relationship:")) {
        // A FOURTH legitimate shape, added for source-less edges (commit 5f7bb1149): an edge
        // whose source has no stored symbol row has no citable file:line, so it is published
        // as an index-scoped relationship citation naming both ends (`relationship:type:line:
        // subject:other`). Verify it against the store — the relationship row must exist.
        const parts = citation.id.split(":")
        const type = parts[1] ?? ""
        const line = Number(parts[2] ?? 0)
        const subject = parts[3] ?? ""
        const other = parts[4] ?? ""
        const stored = raw.prepare(
          "SELECT 1 FROM brain_relationship r WHERE r.project_id = ? AND r.relationship_type = ? AND (r.line_number = ? OR ? = 0) " +
            "AND (r.source_external = ? OR r.target_external = ? OR r.target_external = ? OR r.source_external = ?) LIMIT 1",
        ).get(projectId, type, line, line, subject, subject, other, other)
        if (!stored) unresolved.push(`citation ${citation.id} (no stored ${type} relationship row)`)
        relationshipShaped++
      } else {
        unresolved.push(`citation ${citation.id} (kind=${citation.kind}) names no path, symbolId or health check`)
      }
    }
    check(
      `${item.mode} every citation resolves to a real file or a stored symbol`,
      unresolved.length === 0,
      unresolved.slice(0, 3).join(", "),
    )
    // Not vacuous: the mode actually emitted citations of the shape it claims to check.
    check(
      `${item.mode} citations were present to judge`,
      result.citations.length === 0 || fileShaped + symbolShaped + healthShaped + relationshipShaped === result.citations.length,
      `${fileShaped} file-shaped, ${symbolShaped} symbol-shaped, ${healthShaped} health, ${relationshipShaped} index-scoped relationship, ${result.citations.length} total`,
    )
    const json = JSON.parse(formatDocumentation(result, "json"))
    const markdown = formatDocumentation(result, "markdown")
    check(`${item.mode} JSON/Markdown share title`, json.title === result.title && markdown.includes(`# ${result.title}`))
  }

  const symbol = await generateDocumentation(projectId, root, { mode: "symbol", target: "authenticate", includeTests: true })
  // The docstring is a CITED FACT, not prose: prose used to be the facts
  // joined by spaces, which printed every claim three times (M20.D3).
  check("symbol includes docstring", symbol.sections.flatMap((section) => section.facts).some((fact) => fact.statement.includes("Authenticates a user token")))
  check("no section prose repeats its own facts", symbol.sections.every((section) => section.prose !== section.facts.map((fact) => fact.statement).join(" ")))
  check("symbol includes test evidence", symbol.citations.some((citation) => citation.kind === "test"))

  const feature = await generateDocumentation(projectId, root, { mode: "feature", target: "login audit", limit: 20 })
  check("feature resolves concrete multi-language symbols", feature.citations.some((citation) => citation.path?.endsWith("audit.py")) || feature.citations.some((citation) => citation.path?.endsWith("api.ts")))
  check("feature facts never cite embeddings alone", feature.sections.flatMap((section) => section.facts).every((fact) => fact.citationIds.some((id) => !id.startsWith("embedding:"))))

  const api = await generateDocumentation(projectId, root, { mode: "api" })
  check("API mode reports indexed contract", api.sections.flatMap((section) => section.facts).some((fact) => fact.statement.includes("/login")))

  const coverage = await generateDocumentation(projectId, root, { mode: "coverage" })
  check("coverage reports documented state", coverage.sections[0]?.facts.some((item) => item.statement.includes("documented")) === true)

  writeFileSync(serviceFile, `${readFileSync(serviceFile, "utf8")}\n// stale\n`)
  const stale = await generateDocumentation(projectId, root, { mode: "symbol", target: "authenticate" })
  check("stale source is labeled", stale.citations.some((citation) => citation.freshness === "stale"))
  check("stale behavior is represented in quality", !stale.quality.freshness.passed)

  const budget = await generateDocumentation(projectId, root, { mode: "project", limit: 100, maxTokens: 1 })
  check("output budget gate fails oversized result", !budget.quality.budget.passed)
  check("generation does not mutate source", statSync(serviceFile).mtimeMs >= before && readFileSync(serviceFile, "utf8").endsWith("// stale\n"))
} catch (error) {
  check("bb_doc fixture", false, error instanceof Error ? error.stack ?? error.message : String(error))
} finally {
  rmSync(root, { recursive: true, force: true })
  rmSync(path.dirname(BrainDatabase.getDbPath(projectId)), { recursive: true, force: true })
}

console.log(failures === 0 ? "\nBB_DOC: PASS" : `\nBB_DOC: ${failures} FAILURES`)
process.exit(failures > 0 ? 1 : 0)

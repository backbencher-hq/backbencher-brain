// SEC-004: a repo-committed file read is not untrusted input.
// POSITIVES (no lead): the SQL comes from a committed migration.
// NEGATIVES (MUST still lead): the path can be attacker-influenced.
// The NEGATIVE cases are the false-negative risk the fix could introduce.
import { analyzeSymbol } from "../../../../src/intelligence/security/rebuild/engine"

const CASES = [
  { id: "literal-path", expectLead: false,
    src: `function buildDatabase(pool) {\n  return pool.query(fs.readFileSync("./migrations/001.sql", "utf8"));\n}\n` },
  { id: "const-literal-then-read", expectLead: false,
    src: `function run(pool) {\n  const MIGRATION = "./migrations/003.sql";\n  const sql = fs.readFileSync(MIGRATION, "utf8");\n  return pool.query(sql);\n}\n` },
  { id: "path-join-anchored-const", expectLead: false,
    src: `function buildDatabase(pool) {\n  const migration = path.join(__dirname, "migrations", "002.sql");\n  return pool.query(fs.readFileSync(migration, "utf8"));\n}\n` },
  { id: "NEG request-driven-path", expectLead: true,
    src: `function h(req, pool) {\n  const f = req.query.file;\n  return pool.query(fs.readFileSync(f, "utf8"));\n}\n` },
  { id: "NEG template-interpolated-path", expectLead: true,
    src: `function h(req, pool) {\n  const sql = fs.readFileSync(\`./m/\${req.query.name}.sql\`, "utf8");\n  return pool.query(sql);\n}\n` },
  // NOTE: these two assign FIRST and query second. Nested directly
  // (`pool.query(fs.readFileSync(...))`) SEC-008's containment legitimately
  // fires first — the read IS the statement — so that shape cannot isolate
  // SEC-004's guard. The assignment form can.
  { id: "NEG function-result-path", expectLead: true,
    src: `function h(req, pool) {\n  const sql = fs.readFileSync(resolvePath(req.query.p), "utf8");\n  return pool.query(sql);\n}\n` },
  { id: "NEG unanchored-join", expectLead: true,
    src: `function h(req, pool) {\n  const sql = fs.readFileSync(path.join(req.body.dir, "x.sql"), "utf8");\n  return pool.query(sql);\n}\n` },
]

let fail = 0
for (const c of CASES) {
  const leads = analyzeSymbol({ language: "javascript", source: c.src, symbolId: "s", file: "f.js" }, {})
  const got = leads.length > 0
  const ok = got === c.expectLead
  if (!ok) fail++
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${c.id.padEnd(28)} expected=${c.expectLead ? "lead" : "no-lead"} got=${got ? "lead(" + leads.length + ")" : "no-lead"}`)
}
console.log(`\nSEC-004: ${CASES.length - fail}/${CASES.length} cases as expected`)
process.exit(fail === 0 ? 0 : 1)

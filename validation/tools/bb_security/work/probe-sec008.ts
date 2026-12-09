// SEC-008: a source nested INSIDE the sink's own argument is the operand, not a flow.
// POSITIVES (no lead): `X=$(curl ...)` captures a status code; `query(fs.readFileSync(..))`
//                     passes the read AS the statement.
// NEGATIVES (MUST still lead): a genuine assignment flow from source to sink.
import { analyzeSymbol } from "../../../../src/intelligence/security/rebuild/engine"

const CASES = [
  { id: "bash: curl inside $()", expectLead: false, lang: "bash",
    src: `f() {\n  local HTTP=${"$("}curl -s -w '%{http_code}' "http://h/b")\n  echo $HTTP\n}\n` },
  { id: "js: readFile inside query()", expectLead: false, lang: "javascript",
    src: `function run(pool, pool2) {\n  return pool.query(fs.readFileSync("./m/01.sql", "utf8"));\n}\n` },
  { id: "NEG js: read then query", expectLead: true, lang: "javascript",
    src: `function run(pool, req) {\n  const sql = fs.readFileSync(req.query.f, "utf8");\n  return pool.query(sql);\n}\n` },
  { id: "NEG bash: substitution with source", expectLead: true, lang: "bash",
    src: `f() {\n  local o\n  o=$(cat $1)\n  echo $o\n}\n` },
]

let fail = 0
for (const c of CASES) {
  const leads = analyzeSymbol({ language: c.lang, source: c.src, symbolId: "s", file: "f" }, {})
  const got = leads.length > 0
  const ok = got === c.expectLead
  if (!ok) fail++
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${c.id.padEnd(30)} expected=${c.expectLead ? "lead" : "no-lead"} got=${got ? "lead(" + leads.length + ")" : "no-lead"}`)
}
console.log(`\nSEC-008: ${CASES.length - fail}/${CASES.length} cases as expected`)
process.exit(fail === 0 ? 0 : 1)

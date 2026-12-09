// SEC-006 red/green: the parameterized-query false positive.
//
// POSITIVE cases (must produce NO lead): `query(sql, paramsArray)` where the
// bound-values array is inline OR assigned on a previous line.
// NEGATIVE controls (must STILL produce a lead): the second argument is not an
// array literal — a runtime value, a request field, or a built string.
//
// Run: npx tsx validation/tools/bb_security/work/probe-sec006.ts
// Exit: 0 when every case matches its expectation.
import { analyzeSymbol } from "../../../../src/intelligence/security/rebuild/engine"

interface Case {
  id: string
  expectLead: boolean
  why: string
  source: string
}

const CASES: Case[] = [
  {
    id: "inline-array",
    expectLead: false,
    why: "pool.query(query, [a, b]) — inline bound array",
    source: `function setup(req, pool) {\n  const q = "SELECT * FROM t WHERE id = $1";\n  return pool.query(q, [req.query.id, req.query.y]);\n}\n`,
  },
  {
    id: "multiline-array-const",
    expectLead: false,
    why: "the SampleApp nms shape: const values = [ … ] across 20 lines, then pool.query(query, values)",
    source: `function setupNmsRoutes(req, pool) {
  const query = \`
    INSERT INTO t (a, b, c) VALUES ($1, $2, $3)
  \`;
  const values = [
    req.body.a,
    req.body.b,
    req.body.c,
  ];
  const result = await pool.query(query, values);
  return result;
}
`,
  },
  {
    id: "params-then-call",
    expectLead: false,
    why: "the registration shape: const params = [...]; client.query(upsert, params)",
    source: `function setupRegistrationRoutes(req, client) {
  const upsert = "INSERT INTO b (id, name) VALUES ($1, $2)";
  const params = [
    req.body.businessId,
    req.body.name,
  ];
  await client.query(upsert, params);
}
`,
  },
  {
    id: "NEG runtime-value-second-arg",
    expectLead: true,
    why: "second argument is a function result — NOT a bound array; must still lead",
    source: `function h(req, pool) {
  const sql = "SELECT * FROM t WHERE id = " + req.query.id;
  return pool.query(sql, buildParams(req));
}
`,
  },
  {
    id: "NEG request-field-second-arg",
    expectLead: true,
    why: "second argument is a request field — attacker-influenced, must still lead",
    source: `function h(req, pool) {
  const sql = "SELECT * FROM audits WHERE id = " + req.query.id;
  return pool.query(sql, req.body.filters);
}
`,
  },
  {
    id: "NEG only-one-arg",
    expectLead: true,
    why: "a single interpolated argument is a genuine injection shape",
    source: `function h(req, pool) {
  const id = req.query.id;
  return pool.query("SELECT * FROM t WHERE id = '" + id + "'");
}
`,
  },
  {
    id: "NEG array-ofUnknown-var",
    expectLead: true,
    why: "second arg is a variable that is NOT an array literal in this symbol",
    source: `function h(req, pool) {
  const sql = "DELETE FROM t WHERE id = " + req.query.id;
  return pool.query(sql, unknownParams);
}
`,
  },
  {
    id: "ternary-both-arrays",
    expectLead: false,
    why: "the crud_routes shape: const queryParams = cond ? [a,b] : [a] — one values array, two shapes",
    source: `function setupCrudRoutes(req, pool) {
  const langParam = req.query.has_language;
  const query = "SELECT * FROM t WHERE b = $1 AND l = $2";
  const queryParams = langParam
    ? [req.body.businessId, langParam]
    : [req.body.businessId];
  return pool.query(query, queryParams);
}
`,
  },
  {
    id: "NEG ternary-one-branch-runtime",
    expectLead: true,
    why: "cond ? [a] : compute() — the else branch is NOT proven bound, so this must still lead",
    source: `function h(req, pool) {
  const sql = "SELECT * FROM t WHERE id = " + req.query.id;
  const params = req.query.legacy ? [req.body.id] : buildLegacyParams(req);
  return pool.query(sql, params);
}
`,
  },
  {
    id: "NEG array-then-string-built",
    expectLead: true,
    why: "a values array built by a string concat is not a literal array",
    source: `function h(req, pool) {
  const sql = "SELECT * FROM t WHERE id = " + req.query.id;
  const params = "[" + req.body.list + "]";
  return pool.query(sql, params);
}
`,
  },
]

let fail = 0
for (const c of CASES) {
  const leads = analyzeSymbol(
    { language: "javascript", source: c.source, symbolId: "s", file: "f.js" },
    {},
  )
  const got = leads.length > 0
  const ok = got === c.expectLead
  if (!ok) fail++
  const mark = ok ? "PASS" : "FAIL"
  console.log(
    `  ${mark}  ${c.id.padEnd(28)} expected=${c.expectLead ? "lead" : "no-lead"} got=${got ? "lead(" + leads.length + ")" : "no-lead"}`,
  )
  if (!ok) console.log(`          ${c.why}`)
}
console.log(`\nSEC-006: ${CASES.length - fail}/${CASES.length} cases as expected`)
process.exit(fail === 0 ? 0 : 1)

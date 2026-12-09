// Does each declared "leads"-tier spec actually PRODUCE a lead on an obvious
// vulnerable shape? If a language's spec cannot fire, that language is
// unsupported in practice and its zero is silent, not declared.
import { analyzeSymbol } from "../../../../src/intelligence/security/rebuild/engine"

const cases: Array<{ lang: string; source: string; expect: string }> = [
  {
    lang: "javascript",
    expect: "sql_injection",
    source: `function h(req, db) {\n  const q = "SELECT * FROM t WHERE id = " + req.query.id;\n  return db.query(q);\n}\n`,
  },
  {
    lang: "typescript",
    expect: "sql_injection",
    source: `function h(req: any, db: any) {\n  const q = "SELECT * FROM t WHERE id = " + req.query.id;\n  return db.query(q);\n}\n`,
  },
  {
    lang: "python",
    expect: "sql_injection",
    source: `def h(request, cursor):\n    q = "SELECT * FROM t WHERE id = " + request.args.get("id")\n    return cursor.execute(q)\n`,
  },
  {
    lang: "dart",
    expect: "command_injection",
    source: `void h(HttpRequest req) {\n  final path = req.uri.queryParameters['p'];\n  Process.runSync('sh', [path]);\n}\n`,
  },
  {
    lang: "bash",
    expect: "code_injection",
    // CORRECTED: the old fixture was a curl in COMMAND position plus a
    // QUOTED substitution. The first is the program being run, not data
    // (SEC-008); the second sits inside a double-quoted string, which the
    // bash masker blanks by design, so no rule can see it. This fixture
    // carries a source a command actually consumes, unquoted.
    source: "F=$1\nout=$(cat $F)\necho $out\n",

  },
]

let failures = 0
for (const c of cases) {
  const leads = analyzeSymbol({ language: c.lang, source: c.source, symbolId: "s", file: "f" }, {})
  const got = leads.map((l) => l.vulnerability)
  const ok = got.length > 0
  if (!ok) failures++
  console.log(`${c.lang.padEnd(12)} leads=${String(leads.length).padStart(2)} ${ok ? "OK  " : "ZERO"} ${got.join(",") || "(none) — expected something in " + c.expect}`)
}
console.log(`\n${failures} language(s) produced ZERO leads on a template-vulnerable shape`)
process.exit(failures > 0 ? 1 : 0)

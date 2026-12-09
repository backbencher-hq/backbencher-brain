import { analyzeSymbol } from "../../../../src/intelligence/security/rebuild/engine"
// Isolate: does the 'last' selector work when the source reaches the last arg?
const cases: Array<[string,string]> = [
  ["direct last-arg taint", `function h(req,res){\n  return res.redirect(302, req.query.next);\n}\n`],
  ["local of source, last arg", `function h(req,res){\n  const u = req.query.next;\n  return res.redirect(302, u);\n}\n`],
  ["through new URL (call)", `function h(req,res){\n  const t = req.query.u;\n  const r = new URL(t);\n  return res.redirect(302, r.toString());\n}\n`],
]
for (const [label, src] of cases) {
  const leads = analyzeSymbol({ language: "javascript", source: src, symbolId: "s", file: "f.js" }, {})
  console.log(label.padEnd(30), "->", leads.map(l=>l.vulnerability).join(",") || "NONE")
}
process.exit(0)

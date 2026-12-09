// The four declared rule families that produced ZERO leads on SampleApp:
// xss, insecure_deserialization, ssrf, open_redirect.
// A zero is only honest if the rule CAN fire. This asks each one directly.
import { analyzeSymbol } from "../../../../src/intelligence/security/rebuild/engine"

const CASES = [
  { family: "xss", expect: "xss", src: `function h(req, el) {\n  const v = req.query.q;\n  el.innerHTML = v;\n}\n` },
  { family: "insecure_deserialization", expect: "insecure_deserialization",
    src: `function h(req) {\n  const blob = req.body.data;\n  return unserialize(blob);\n}\n` },
  { family: "ssrf", expect: "ssrf",
    src: `function h(req) {\n  const url = req.query.url;\n  return axios.get(url);\n}\n` },
  { family: "open_redirect", expect: "open_redirect",
    src: `function h(req, res) {\n  const next = req.query.next;\n  return res.redirect(next);\n}\n` },
]

let dead = 0
for (const c of CASES) {
  const leads = analyzeSymbol({ language: "javascript", source: c.src, symbolId: "s", file: "f.js" }, {})
  const fams = leads.map((l) => l.vulnerability)
  const ok = fams.includes(c.expect as any)
  if (!ok) dead++
  console.log(`  ${ok ? "FIRES" : "DEAD "}  ${c.family.padEnd(26)} got=[${fams.join(",") || "none"}]`)
}
console.log(`\n${dead} of ${CASES.length} declared family(ies) cannot fire on a canonical shape`)
process.exit(0)

/**
 * PY-B-001 fix probe: Python Flask/FastAPI endpoint discovery must return endpoints
 * (the over-escaped .source guards made every Python arm fall through to null).
 * Usage: bun run validation/python-lane/review-2026-12-26/verify-python-endpoint-discovery.mts
 */
import { CrossLanguageSymbolDiscovery } from "../../../src/ast/cross-language-symbol-discovery"

const raw = `@app.route("/api/users")\ndef list_users():\n    pass\n\n@app.get("/api/items/<int:item_id>")\ndef get_item(item_id):\n    pass\n`
const result: any = { symbols: [], rawContent: raw, language: "python" }
const m = new Map<string, any>([["/x/app.py", result]])
const out = (await CrossLanguageSymbolDiscovery.discoverCrossLanguageSymbols(m)) as any[]
const endpoints = out.filter((e) => String(e.type).toLowerCase().includes("endpoint"))
const names = endpoints.map((e) => e.name)
if (endpoints.length < 2 || !names.some((n) => n.includes("/api/users"))) {
  console.error(`FAIL: expected >=2 endpoints incl /api/users; got ${JSON.stringify(names)}`)
  process.exit(1)
}
console.log(`PASS: discovered ${endpoints.length} python endpoints: ${names.join(", ")}`)

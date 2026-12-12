import { readFileSync, existsSync } from "node:fs"
import { dirname, resolve } from "node:path"
const W = "<corpus-root>/mcp/backbencher-brain/.corpus3/flutter/packages/flutter/lib/widgets.dart"
const t = readFileSync(W, "utf8")
const ex = [...t.matchAll(/^\s*export\s+['"]([^'"]+)['"]/gm)].map(m => m[1])
console.log("widgets.dart exports:", ex.length, ex.slice(0, 3))
const one = resolve(dirname(W), ex[0]!)
console.log("first export ->", one, "exists:", existsSync(one))

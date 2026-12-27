import { run } from "./probe"
for (const [n, s] of [
  ["extDestructure", `const { join } = require("path")\njoin("a","b")`],
  ["extAlias", `const { join: j } = require("path")\nj("a")`],
  ["extNamespace", `const p = require("path")\np.join("a")`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), JSON.stringify(r.metadata))
}

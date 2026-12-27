import { run } from "./probe"
for (const [n, s] of [
  ["reqDestructure", `const { helper } = require("./lib")\nhelper()`],
  ["reqDestructureAlias", `const { helper: h } = require("./lib")\nh()`],
  ["reqNamespace", `const lib = require("./lib")\nlib.helper()`],
  ["reqDefault", `const lib = require("./lib")\nlib()`],
  ["importDestructure", `import { helper } from "./lib"\nhelper()`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n)
  console.log("  SYMS:", res.symbols.map((x:any)=>`${x.kind}:${x.name}`).join(", "))
  for (const r of res.relationships) console.log("  ", r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), JSON.stringify(r.metadata))
}

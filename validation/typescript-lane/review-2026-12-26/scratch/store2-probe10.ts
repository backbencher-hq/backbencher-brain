import { run } from "./probe"
for (const [n, src] of [
  ["destrRequire", `const { helper } = require('./lib')\nhelper()`],
  ["destrRequireAlias", `const { helper: h } = require('./lib')\nh()`],
  ["destrImport", `import { helper } from './lib'\nconst { helper: h2 } = require('./lib')\nh2()`],
  ["requireMember", `const lib = require('./lib')\nlib.helper()`],
  ["exportEq", `export = helper\nfunction helper(){}`],
] as Array<[string,string]>) {
  const { res } = await run(src, "probe.ts")
  console.log("==", n, "IMPORTS", JSON.stringify((res as any).imports))
  for (const r of (res.relationships as any[])) if (r.type === "imports" || r.type === "calls") console.log("  ", r.type, r.target, JSON.stringify(r.metadata))
}

// Review probe (2026-12-30), part 3: is `part_of` reachable on the SERVED grammar?
// The analyzer's own header + the analyze() comment claim the served build lexes a triple-slash
// directive as a COMMENT, so the pass "emits NOTHING"; the docs table claims 49 part_of edges on
// the population. wasm/tree-sitter-typescript.wasm digests to the PINNED patched build
// (b75fa34c…), so this probe answers which statement the running code agrees with.
import { run } from "./probe"

const src = `/// <reference path="./types.d.ts" />
/// <reference types="node" />
/// <reference lib="dom" />
/// <reference no-default-lib="true"/>
export const x = 1
`
const { tree, res } = await run(src, "directives.ts")
console.log("root hasError:", tree.rootNode.hasError)
// what node type does the grammar actually produce for the first line?
const first = tree.rootNode.namedChild(0)
console.log("first named child of program:", first?.type, JSON.stringify(first?.text))
const rows = (res.relationships as any[]).filter((r) => r.type === "part_of")
console.log("part_of rows:", rows.length)
for (const r of rows)
  console.log(" ", r.source, "->", JSON.stringify(r.target), "line", r.line_number, JSON.stringify(r.metadata))

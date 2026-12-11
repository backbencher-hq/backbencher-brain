import { readFileSync } from "node:fs"
import { getParser } from "../../src/ast/engine"
const mod: any = await import("../../src/ast/real-typescript-analyzer")
const Cls = Object.values(mod).find((v: any) => typeof v === "function" && String(v.name).endsWith("Analyzer")) as any
const abs = "validation/m14/fixtures/typescript/mixin-application.ts"
const c = readFileSync(abs, "utf8")
const t = await getParser("typescript")
const r = new Cls().analyze((await t.parse(c)).rootNode, c, abs)
for (const x of r.relationships ?? []) if (["mixes_in","extends","part_of"].includes(x.type)) console.log(x.type, x.source, "->", x.target, "line", x.line_number)

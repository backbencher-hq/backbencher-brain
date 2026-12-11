import { readFileSync } from "node:fs"
const file = process.argv[2]
const content = readFileSync(file, "utf8")
const eng: any = await import("../../../../src/ast/engine")
const res = await eng.ASTEngine.parseFile(file, content) as any
const ai = (res.relationships ?? []).filter((x: any) => x.type === "imports")
for (const x of ai) console.log(`${x.source} -> ${x.target}  sfcDelegated=${x.metadata?.sfcDelegated} off=${x.metadata?.sfcLineOffset} module=${x.metadata?.module}`)

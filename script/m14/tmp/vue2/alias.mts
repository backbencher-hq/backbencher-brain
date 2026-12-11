const file = process.argv[2]
const { readFileSync } = await import("node:fs")
const content = readFileSync(file, "utf8")
const eng: any = await import("../../../../src/ast/engine")
const res = await eng.ASTEngine.parseFile(file, content) as any
for (const x of (res.relationships??[]).filter((y:any)=>y.type==="imports"))
  console.log(`${x.target}   alias=${JSON.stringify(x.metadata?.alias)} module=${x.metadata?.module}`)

import { run } from "./probe"
for (const [name, src] of [
  ["moduleShort", `function h(){}\nconst obj = { h }`],
  ["modulePair", `function h(){}\nconst obj = { key: h }`],
  ["fnShort", `function h(){}\nfunction f(){ const obj = { h } }`],
  ["fnPair", `function h(){}\nfunction f(){ const obj = { key: h } }`],
] as Array<[string,string]>) {
  const { res } = await run(src)
  console.log(name, res.relationships.map((r:any)=>`${r.type}:${r.source}->${r.target}`).join(" | "))
}

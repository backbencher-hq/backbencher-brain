import { run } from "./probe"
const { res } = await run(`namespace Ns { export class B {} }\nfunction f(){ new Ns.B() }`)
for (const r of res.relationships) console.log(r.type, r.source, "->", r.target, JSON.stringify(r.metadata))

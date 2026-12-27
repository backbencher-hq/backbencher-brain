// Call the analyzer directly and check whether the member ctor branch can be reached:
// maybe `callee` passed to receiverOwnerType is the OUTER member_expression but `object`
// is a new_expression only in one path.
import { run } from "./probe"
const { res } = await run(`function f(){ new Ns.W().run() }\nnamespace Ns { export class W { run(){} } }`)
for (const r of res.relationships) console.log(r.type, r.source, "->", r.target, JSON.stringify(r.metadata))

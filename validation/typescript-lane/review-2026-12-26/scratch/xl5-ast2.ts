import { ASTEngine } from "../../../../src/ast/engine"
const src = `table?.emit('pick')
tree.ctx.emit('check')
emit?.('blur')
const events = kafka.producer()
events.emit('user.created')
`
const t: any = await ASTEngine.parseTree("probe.ts", src)
const walk=(n:any,d=0)=>{ if(n.type==="call_expression"){ console.log("CALL", JSON.stringify(String(n.text??"")), "functionType=", n.childForFieldName?.("function")?.type, "fields:", ["function"].map(f=>n.childForFieldName?.(f)?.type)); const fn=n.childForFieldName?.("function"); if(fn){ console.log("  fn", fn.type, JSON.stringify(String(fn.text??""))); for(let i=0;i<fn.childCount;i++) console.log("    child", i, fn.child(i).type, JSON.stringify(String(fn.child(i).text??""))); } } for(let i=0;i<n.childCount;i++) walk(n.child(i),d+1) }
walk(t.tree.rootNode)

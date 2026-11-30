import { parseFile } from "../../../src/ast/pool-worker"
async function main(){
const r:any = await parseFile("/tmp/by/a.kt","/tmp/by",{})
const byType=(r.relationships??[]).reduce((a:any,x:any)=>{a[x.type]=(a[x.type]||0)+1;return a},{})
console.log("rel types:",JSON.stringify(byType))
for(const e of (r.relationships??[]).filter((x:any)=>["implements","extends"].includes(String(x.type)))) console.log(" ",e.type,e.source,"->",e.target)
}
main()

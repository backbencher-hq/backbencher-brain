import fs from "node:fs"
const W="validation/second-lanes/julia"
const res=JSON.parse(fs.readFileSync(W+"/_tmp-residual.json","utf8")) as any[]
const cache=new Map<string,string[]>()
function line(f:string,l:number){let a=cache.get(f);if(!a){try{a=fs.readFileSync(".tmp-julia-stage/"+f,"utf8").split("\n")}catch{a=[]}cache.set(f,a)}return (a[l-1]??"").trim()}
const sel=process.argv.slice(2)
if(sel[0]==="file"){for(const r of res.filter(x=>x.p===sel[1])) console.log(r.p+":"+r.ln,r.pop,r.kind,JSON.stringify(r.tgt),"|",line(r.p,r.ln).slice(0,150))}
else {for(const s of sel){const rows=res.filter(x=>x.leaf===s||x.tgt===s); console.log("=====",s,rows.length); for(const r of rows.slice(0,12)) console.log(" ",r.p+":"+r.ln,r.pop,r.kind,JSON.stringify(r.tgt),"|",line(r.p,r.ln).slice(0,140),"|| md",r.md)}}

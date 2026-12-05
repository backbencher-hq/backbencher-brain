import * as fs from "node:fs"
import { detectLanguageFromPath } from "../../src/ast/language-detection"
const lines=fs.readFileSync("tmp/c-lane3/gate-2000-WALLS.txt","utf8").split("\n").filter(l=>l.startsWith("DUMP\t"))
const cache=new Map<string,string>()
const lang=(f:string)=>{const h=cache.get(f);if(h)return h;let u="?";try{u=detectLanguageFromPath(f,fs.readFileSync(f,"utf8"))??"null"}catch{}cache.set(f,u);return u}
const tab=new Map<string,Map<string,number>>()
for(const l of lines){const p=l.split("\t");const loc=p[4]??"";const i=loc.lastIndexOf(":");const f=i>0?loc.slice(0,i):loc
  const L=lang(f);const k=p[1];if(!tab.has(k))tab.set(k,new Map());const m=tab.get(k)!;m.set(L,(m.get(L)??0)+1)}
console.log(`${"kind".padEnd(13)} ${"c".padStart(7)} ${"cpp".padStart(7)} ${"objc".padStart(7)} ${"other".padStart(7)}`)
for(const [k,m] of [...tab.entries()].sort()){console.log(`${k.padEnd(13)} ${String(m.get("c")??0).padStart(7)} ${String(m.get("cpp")??0).padStart(7)} ${String(m.get("objective-c")??0).padStart(7)} ${String([...m.entries()].filter(([a])=>!["c","cpp","objective-c"].includes(a)).reduce((s,[,v])=>s+v,0)).padStart(7)}`)}

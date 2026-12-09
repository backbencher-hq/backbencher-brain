import { execFileSync } from "node:child_process"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { createHash } from "node:crypto"
import path from "node:path"
import { findDb } from "./state"
const REPO = "<corpus-root>/mcp/backbencher-brain", LANE = REPO + "/validation/tools/bb_index", DATA = LANE + "/bbdata", FIX = LANE + "/fixtures"
function sha(p: string) { return createHash("sha256").update(readFileSync(p)).digest("hex") }
function dbHashes() { const dir = path.dirname(findDb(DATA)!); return Object.fromEntries(readdirSync(dir).filter(f=>f.startsWith("brain.db")).sort().map(f=>[f, sha(path.join(dir,f))])) }
function call(a: any) { let out=""; try { out = execFileSync("npx",["tsx",REPO+"/src/cli/index.ts","tool","bb_index","--dir",FIX,"--args",JSON.stringify(a)],{cwd:REPO,env:{...process.env,BB_DATA_DIR:DATA,BB_NO_AUTO_REFRESH:"1"},encoding:"utf8",timeout:300000,maxBuffer:1<<26}) } catch(e:any){out=String(e.stdout??"")+String(e.stderr??"")}
  let j:any=null; const L=out.split("\n"); for(let i=0;i<L.length;i++) if(L[i].trim()==="{"){try{j=JSON.parse(L.slice(i).join("\n"));break}catch{}}; return j }
// SETTLE: three calls so the tree is fully settled before measuring
for (let i=0;i<3;i++) call({ path: "src", mode: "dir" })
console.log("settled.\n")
const h0 = dbHashes()
const a = call({ path: "src", mode: "dir" })
const h1 = dbHashes()
const b = call({ path: "src/alpha.ts", mode: "file" })
const h2 = dbHashes()
const c = call({ path: "src/gamma.ts", mode: "file" })
const h3 = dbHashes()
console.log("dir  :", a?.outcome, "| candidates", a?.candidates, "| processed", a?.processed)
console.log("file1:", b?.outcome, "| unchanged", b?.unchanged)
console.log("file2:", c?.outcome, "| unchanged", c?.unchanged)
const d=(x:any,y:any)=>Object.keys(y).filter(f=>x[f]!==y[f])
console.log("\ndir  no-op  db files changed:", JSON.stringify(d(h0,h1)))
console.log("file no-op  db files changed:", JSON.stringify(d(h1,h2)))
console.log("file no-op2 db files changed:", JSON.stringify(d(h2,h3)))

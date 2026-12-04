#!/usr/bin/env bash
# Measure ONE fixture repo with the REAL gate. Prints per-type PIPELINE outcome table.
set -uo pipefail
REPO="$1"
cd "$(dirname "$0")/.."
BB_CORPUS_ROOT=$PWD/.jsaudit/corpus npx tsx script/m14/incoming-gate.ts javascript 'js,mjs,cjs,jsx' 0 --json --repo="$REPO" 2>/dev/null \
 | node -e '
let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{
  const j=JSON.parse(s);
  const F=["resolved","ambiguousByDecl","unresolved","externalVerified","externalUnverified","externalRefuted","bindingVerified","bindingRefuted","bindingUnverified","causeDeclared","causeRefuted"];
  const p=j.perType||{};
  const types=Object.keys(p).filter(t=>p[t].edges>0);
  const tot={};for(const k of F)tot[k]=0;
  console.log("FIXTURE '"$REPO"'  parsed="+j.population.parsed+"  verdict="+j.verdict);
  console.log("  "+"type".padEnd(13)+F.map(k=>k.padStart(8)).join("")+"   edges");
  let T=0;
  for(const t of types){
    const q=p[t].project; if(!q)continue;
    T+=p[t].edges;
    const row=F.map(k=>String(q[k]??0).padStart(8)).join("");
    for(const k of F)tot[k]+=(q[k]??0);
    console.log("  "+t.padEnd(13)+row+"   "+p[t].edges);
  }
  console.log("  "+"TOTAL".padEnd(13)+F.map(k=>String(tot[k]).padStart(8)).join("")+"   "+T);
  console.log("  RESIDUAL (amb+unresolved) = "+(tot.ambiguousByDecl+tot.unresolved)+"   resolved="+tot.resolved);
});'

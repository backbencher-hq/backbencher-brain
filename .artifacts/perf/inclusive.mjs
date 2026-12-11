import fs from 'node:fs'
const p = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const nodes = new Map(p.nodes.map(n => [n.id, n]))
const parent = new Map()
for (const n of p.nodes) for (const c of n.children || []) parent.set(c, n.id)
const self = new Map()
for (let i = 0; i < p.samples.length; i++) self.set(p.samples[i], (self.get(p.samples[i])||0) + (p.timeDeltas[i]||0))
const incl = new Map() // key name@url:line
function keyOf(n){ const cf=n.callFrame; return `${cf.functionName||'(anon)'} @ ${(cf.url||'').split('/').pop()}:${cf.lineNumber}` }
for (const [id, us] of self) {
  const seen = new Set()
  let cur = id
  while (cur !== undefined) {
    const n = nodes.get(cur); if (!n) break
    const k = keyOf(n)
    if (!seen.has(k)) { incl.set(k, (incl.get(k)||0) + us); seen.add(k) }
    cur = parent.get(cur)
  }
}
const total = [...self.values()].reduce((a,b)=>a+b,0)
const rows = [...incl.entries()].sort((a,b)=>b[1]-a[1])
console.log('total ms', (total/1000).toFixed(0))
for (const [k,us] of rows.slice(0,60)) console.log((us/1000).toFixed(0).padStart(7), 'ms incl', ((us/total)*100).toFixed(1).padStart(5)+'%', k)

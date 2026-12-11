import fs from 'node:fs'
const p = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const nodes = new Map(p.nodes.map(n => [n.id, n]))
let t = p.startTime
const bucket = 250 // ms
const buckets = new Map()
for (let i = 0; i < p.samples.length; i++) {
  const dt = p.timeDeltas[i] || 0
  const key = Math.floor((t - p.startTime) / (bucket * 1000))
  t += dt
  const n = nodes.get(p.samples[i])
  const cf = n?.callFrame || {}
  const name = cf.functionName || (cf.url ? '' : '(anon)')
  const where = (cf.url || '').split('/').pop()
  const cur = buckets.get(key) || new Map()
  const k = name === '' ? `[${where}]` : name
  cur.set(k, (cur.get(k) || 0) + dt)
  buckets.set(key, cur)
}
const keys = [...buckets.keys()].sort((a,b)=>a-b)
for (const k of keys) {
  const m = [...buckets.get(k).entries()].sort((a,b)=>b[1]-a[1]).slice(0,3)
  console.log((k*bucket).toString().padStart(6)+"ms", m.map(([n,us])=>`${n}:${(us/1000).toFixed(0)}`).join('  '))
}

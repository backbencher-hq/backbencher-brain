import fs from 'node:fs'
const p = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const nodes = new Map(p.nodes.map(n => [n.id, n]))
const self = new Map()
const total = p.samples.length * (p.timeDeltas?.length ? 1 : 1)
let dur = 0
for (const d of p.timeDeltas) dur += d
// self time per function (node)
const byId = new Map()
for (let i = 0; i < p.samples.length; i++) {
  const id = p.samples[i]
  const dt = p.timeDeltas[i] || 0
  byId.set(id, (byId.get(id) || 0) + dt)
}
const rows = []
for (const [id, us] of byId) {
  const n = nodes.get(id)
  if (!n) continue
  const cf = n.callFrame
  rows.push({ us, name: cf.functionName || '(anon)', url: (cf.url || '').replace(/^file:\/\/.*\/(dist|src)\//, '$1/'), line: cf.lineNumber })
}
rows.sort((a, b) => b.us - a.us)
const totalUs = dur
console.log('total profile us:', totalUs, 'ms:', (totalUs/1000).toFixed(0))
for (const r of rows.slice(0, 45)) {
  console.log((r.us/1000).toFixed(0).padStart(6), 'ms', ((r.us/totalUs)*100).toFixed(1).padStart(5)+'%', r.name, '@', r.url + ':' + r.line)
}

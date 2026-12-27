import { run } from "./probe"
const src = `import fs from 'fs'
import * as path from 'path'
export function f(s: string, a: number[]) {
  const x = fs.readFile('a', 'utf8')
  const y = path.resolve('a')
  const z = s.split(',')
  const w = a.map(n => n * 2)
  return { x, y, z, w }
}`
const { res } = await run(src, "probe.ts")
for (const r of res.relationships as any[]) if (r.type === "calls") console.log(r.target, JSON.stringify(r.metadata).slice(0, 220))

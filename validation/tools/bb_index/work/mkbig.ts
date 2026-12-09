// Build a larger fixture so a kill can land mid-parse rather than after it.
import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs"
import path from "node:path"
const root = path.resolve(import.meta.dirname!, "../fixtures/big")
if (existsSync(root)) rmSync(root, { recursive: true })
mkdirSync(path.join(root, "src"), { recursive: true })
const N = Number(process.argv[2] ?? 120)
for (let i = 0; i < N; i++) {
  const lines = ["// generated fixture file " + i]
  for (let j = 0; j < 12; j++) {
    lines.push(`export function ${"f"}_${i}_${j}(x: number): number {`)
    lines.push(`  const y = x + ${j}`)
    lines.push(`  return y * ${i + 1}`)
    lines.push(`}`)
    lines.push("")
  }
  lines.push(`export function entry_${i}(): number {`)
  for (let j = 0; j < 12; j++) lines.push(`  const v${j} = f_${i}_${j}(${j})`)
  lines.push(`  return ${Array.from({ length: 12 }, (_, j) => `v${j}`).join(" + ")}`)
  lines.push("}")
  writeFileSync(path.join(root, "src", `gen${i}.ts`), lines.join("\n") + "\n")
}
console.log("wrote", N, "files to", root)

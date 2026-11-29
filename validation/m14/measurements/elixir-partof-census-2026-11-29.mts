import { readFileSync, readdirSync, statSync } from "node:fs"
import path from "node:path"
const corpus = "/home/ishaq2321/bb_tests/repositories"
const roots = ["elixir", "gql-absinthe", "phoenix", "otp", "rebar3"]
const files: string[] = []
const walk = (d: string) => {
  let ents: string[] = []
  try { ents = readdirSync(d) } catch { return }
  for (const e of ents) {
    if (e === ".git" || e === "_build" || e === "deps" || e === "node_modules") continue
    const p = path.join(d, e)
    let st
    try { st = statSync(p) } catch { continue }
    if (st.isDirectory()) walk(p)
    else if (p.endsWith(".ex") || p.endsWith(".exs")) files.push(p)
  }
}
for (const r of roots) walk(path.join(corpus, r))
// E11 falsifier for `part_of`: a compile-time FILE INCLUSION that names its file LITERALLY.
const re = /Code\.(require_file|compile_file|eval_file)\(\s*"([^"]+)"|require_file\(\s*"([^"]+)"/g
let literal = 0
const samples: string[] = []
for (const f of files) {
  const src = readFileSync(f, "utf8")
  if (!/Code\.(require_file|compile_file|eval_file)/.test(src)) continue
  const r = new RegExp(re.source, "g")
  let m: RegExpExecArray | null
  while ((m = r.exec(src))) {
    const p = m[2] ?? m[3]
    if (!p || p.includes("#{")) continue
    literal++
    if (samples.length < 6) samples.push(`${path.relative(corpus, f)}: ${p}`)
  }
}
console.log(JSON.stringify({ files: files.length, literalIncludeSites: literal }))
console.log(samples.join("\n"))

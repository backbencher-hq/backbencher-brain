/** HOW MANY `by` DELEGATION CLAUSES DOES THE CORPUS HAVE? Counted from the GRAMMAR, not the payload. */
import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import * as path from "node:path"
const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const repo = process.argv[2] ?? "Exposed"
const outPath = process.argv[3] ?? `validation/m14/measurements/kotlin-delegation-census-${repo}-2026-11-29.json`
const dir = path.join(CR, repo)
async function main(): Promise<void> {
  const files = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 })
    .split("\0").filter((f) => f.endsWith(".kt") || f.endsWith(".kts"))
  const p: any = await getParser("kotlin")
  let classDelegations = 0, propertyDelegates = 0, filesWithClassDelegation = 0
  let implementsForDelegated = 0, refsForDelegated = 0
  const examples: string[] = []
  const targets: string[] = []
  for (const f of files) {
    let src: string
    try { src = execFileSync("git", ["-C", dir, "show", `HEAD:${f}`], { encoding: "utf8", maxBuffer: 1 << 26 }) } catch { continue }
    let tree: any
    try { tree = p.parse(src) } catch { continue }
    if (!tree) continue
    const found: string[] = []
    const walk = (n: any) => {
      if (n.type === "explicit_delegation") {
        // the delegated TYPE is the user_type child
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (c && c.type === "user_type") found.push(String(c.text))
        }
      } else if (n.type === "property_delegate") propertyDelegates++
      for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i))
    }
    walk(tree.rootNode)
    if (found.length > 0) {
      classDelegations += found.length
      filesWithClassDelegation++
      for (const t of found) targets.push(t)
      if (examples.length < 6) examples.push(`${f}: ${found.join(", ")}`)
    }
    tree.delete?.()
  }
  // now: for those files, is an implements edge emitted for the delegated type?
  const delegated = new Set(targets)
  for (const f of files) {
    let r: any
    try { r = await (parseFile as any)(path.join(dir, f), dir) } catch { continue }
    if (!r || r.fallback) continue
    for (const x of r.relationships ?? []) {
      const t = String(x.type ?? "")
      if (!delegated.has(String(x.target ?? ""))) continue
      if (t === "implements") implementsForDelegated++
      if (t === "references") refsForDelegated++
    }
  }
  const out = {
    at: new Date().toISOString(), repo, files: files.length,
    classDelegationSites: classDelegations,
    filesWithClassDelegation,
    distinctDelegatedTypes: delegated.size,
    propertyDelegateSites: propertyDelegates,
    implementsEdgesTargetingADelegatedType: implementsForDelegated,
    referencesEdgesTargetingADelegatedType: refsForDelegated,
    examples,
  }
  writeFileSync(outPath, JSON.stringify(out, null, 2))
  console.log(JSON.stringify(out, null, 2))
}
main()

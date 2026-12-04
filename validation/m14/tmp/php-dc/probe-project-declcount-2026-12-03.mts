/** THE GATE'S PER-PROJECT KEY SPACE, replicated over ONE repo, to settle _initDetab. */
import { execFileSync } from "node:child_process"
import { readFileSync, realpathSync, statSync } from "node:fs"
import * as path from "node:path"
const ROOT = path.resolve(new URL("../../../../", import.meta.url).pathname)
const { parseFile } = await import(path.join(ROOT, "src/ast/pool-worker.ts"))
const REPO = "<corpus-root>/bb_tests/repositories/FSharp.Formatting"
const F = `${REPO}/csharp/MarkdownSharpTests/source/php/markdown.php`
let real = "?"; try { real = realpathSync(F) } catch (e: any) { real = "ERR " + e.message }
console.log("file realpath:", real)
console.log("is symlink:", real !== F)
const tracked = execFileSync("git", ["-C", REPO, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean)
const files = tracked.map((r) => path.join(REPO, r)).filter((p) => /\.(php|phpt)$/i.test(p)).filter((p) => { try { return statSync(p).size <= 1048576 } catch { return false } })
console.log("admitted files in repo:", files.length, "· this file admitted:", files.includes(F))
const seen = new Set<string>()
let parsedN = 0, hasIn = 0
const d = new Map<string, number>()
for (const abs of files) {
  let rp: string; try { rp = realpathSync(abs) } catch { rp = abs }
  if (seen.has(rp)) continue; seen.add(rp)
  let res: any; try { res = await parseFile(abs, REPO, { projectRoot: REPO } as any) } catch { continue }
  parsedN++
  for (const s of res.symbols ?? []) {
    const n = String(s?.name ?? ""); if (!n) continue
    const q = String((s as any)?.qualifiedName ?? (s as any)?.metadata?.fqn ?? "")
    const gq = q && q !== n ? q : ""
    d.set(n, (d.get(n) ?? 0) + 1); if (gq) d.set(gq, (d.get(gq) ?? 0) + 1)
    if (n === "_initDetab") hasIn++
  }
}
console.log("parsed:", parsedN, "· _initDetab symbols seen:", hasIn, "· declCount[_initDetab]:", d.get("_initDetab") ?? 0)

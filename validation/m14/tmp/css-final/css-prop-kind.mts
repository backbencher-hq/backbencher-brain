/** What KIND does a `--x` DECLARATION get? The pricing census filters on it, so it must be measured. */
import { writeFileSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"
const root = mkdtempSync(path.join(tmpdir(), "css-pk-"))
const p = path.join(root, "s.css")
writeFileSync(p, `:root { --a: 1px; --b: 2px; }\n.x { --c: 3px; color: var(--a); }\n@property --d { syntax: '<color>'; inherits: false; initial-value: red; }\n`)
const r: any = await parseFile(p, "repo", { projectRoot: root } as any)
for (const s of (r.symbols ?? []) as any[]) {
  const md = (s.metadata ?? {}) as any
  console.log(`  kind=${String(s.kind).padEnd(10)} name=${String(s.name).padEnd(30)} isCustomPropertyScope=${md.isCustomPropertyScope} isPropertyRegistration=${md.isPropertyRegistration} mdkeys=${Object.keys(md).join(",")}`)
}

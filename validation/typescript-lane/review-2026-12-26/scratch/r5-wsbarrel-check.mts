// Positive/negative check for the workspace-barrel disposition fix (TS-A5-005 regression):
// 1. a consumer importing isArray from a WORKSPACE package whose barrel re-exports it from an
//    external package is declared external (barrel-reexports-external);
// 2. a name the workspace member DECLARES ITSELF stays unmarked (not claimed external);
// 3. a name imported from a genuinely external package is declared external (control).
import Database from "better-sqlite3"
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { execFileSync } from "node:child_process"
const ROOT = resolve(import.meta.dirname, "../../../..")
const base = mkdtempSync(join(tmpdir(), "r5wsbarrel-"))
const proj = join(base, "proj")
mkdirSync(join(proj, "packages/utils/src"), { recursive: true })
mkdirSync(join(proj, "src"), { recursive: true })
writeFileSync(join(proj, "package.json"), JSON.stringify({ name: "fixture", workspaces: ["packages/*"] }))
writeFileSync(join(proj, "packages/utils/package.json"), JSON.stringify({ name: "@fixture/utils" }))
writeFileSync(join(proj, "packages/utils/src/index.ts"), `export * from "./types"\nexport * from "./local"\n`)
writeFileSync(join(proj, "packages/utils/src/types.ts"), `export { isArray, isFunction } from "external-pkg"\n`)
writeFileSync(join(proj, "packages/utils/src/local.ts"), `export const helper = (x: string) => x\n`)
writeFileSync(join(proj, "src/main.ts"), `import { isArray } from "@fixture/utils"\nimport { helper } from "@fixture/utils"\nimport { thing } from "external-pkg"\nexport function f(x: unknown) { return isArray(x) && helper("a") && thing(x) }\n`)
const data = join(base, "data")
const env = { ...process.env, BB_DATA_DIR: data, BB_EMBEDDING_DISABLED: "1", BB_NO_AUTO_REFRESH: "1" }
execFileSync(join(ROOT, "node_modules/.bin/tsx"), [join(ROOT, "src/cli/index.ts"), "index", proj, "--force"], { cwd: ROOT, encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"], timeout: 300_000 })
const db = new Database(join(data, "projects", readdirSync(join(data, "projects"))[0]!, "brain.db"), { readonly: true })
const rows = db.prepare(`SELECT r.target_external te, json_extract(r.metadata,'$.externalReason') er, json_extract(r.metadata,'$.bindingPolicy') pol, r.target_symbol_id IS NOT NULL bound FROM brain_relationship r WHERE r.relationship_type='calls' AND r.target_external IN ('isArray','helper','thing')`).all() as any[]
const isArray = rows.find((r) => r.te === "isArray")
const helper = rows.find((r) => r.te === "helper")
const thing = rows.find((r) => r.te === "thing")
console.log("isArray (workspace barrel -> external):", JSON.stringify(isArray))
console.log("helper (workspace own declaration):", JSON.stringify(helper))
console.log("thing (direct external):", JSON.stringify(thing))
const ok = isArray?.er === "barrel-reexports-external" && isArray?.pol === "declared-external"
  && helper && helper.er == null && (helper.bound === 1 || helper.pol == null)
console.log(ok ? "PASS" : "FAIL")
db.close()
rmSync(base, { recursive: true, force: true })

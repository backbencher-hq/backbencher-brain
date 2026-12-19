// What EXACTLY differs between the on-disk published artifact and a fresh build?
import { readFileSync, writeFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
const root = "<corpus-root>/mcp/backbencher-brain"
const disk = readFileSync(`${root}/docs/data/public-tools.json`, "utf8")
// Build the expected artifact by driving the generator's own exporter.
const out = execFileSync("npx", ["tsx", "-e", `
import { artifactExport } from "./script/verify-tool-docs-artifact-probe"
`], { cwd: root, encoding: "utf8" }).toString()

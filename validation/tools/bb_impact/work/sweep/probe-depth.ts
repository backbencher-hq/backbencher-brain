import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { measureDepthCap } from "./depth-fixture"
const ROOT = process.cwd()
const db = join(ROOT, "validation/tools/bb_impact/work/sweep/bbdata-depth")
mkdirSync(db, { recursive: true })
const m = await measureDepthCap(db, 12)
console.log(JSON.stringify(m, null, 2))

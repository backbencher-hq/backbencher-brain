import { run, dump } from "./probe"
import * as fs from "fs"
const src = fs.readFileSync(process.argv[2]!, "utf8")
const { res } = await run(src, "super2.ts")
const { syms, rels } = dump(res)
console.log(JSON.stringify({ syms, rels }, null, 1))

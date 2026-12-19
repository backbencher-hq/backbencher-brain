import fs from "node:fs"
import * as path from "node:path"
import { detectLanguageFromPath } from "../../../src/ast/language-detection"
const root = process.argv[2]!
const files: string[] = []
function walk(d: string) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = d + "/" + e.name
    if (e.isDirectory()) { if (e.name !== ".git") walk(p) }
    else if (e.name.endsWith(".jl")) files.push(p)
  }
}
walk(root)
// Parse using/import statements with continuation lines.
const explicit = new Map<string, {pkg:string, file:string, line:number}[]>()
const pkgImports = new Map<string, {file:string, pkg:string, line:number}[]>()
for (const f of files) {
  const rel = f.slice(root.length + 1)
  const lines = fs.readFileSync(f, "utf8").split("\n")
  let i = 0
  while (i < lines.length) {
    const t = lines[i]!.trim()
    if (!/^(?:using|import)\s/.test(t)) { i++; continue }
    // gather continuation: while line ends with "," or next line is indented and starts with identifier/comma
    let stmt = t
    let j = i
    while (true) {
      const cur = lines[j]!.trim()
      // strip trailing comment crudely: stop if contains #? keep simple: ignore
      const trimmed = cur.replace(/#.*$/, "").trimEnd()
      const endsComma = trimmed.endsWith(",")
      if (j + 1 < lines.length && endsComma) { j++; stmt += " " + lines[j]!.trim(); continue }
      break
    }
    // strip leading keyword
    const kw = stmt.startsWith("using") ? "using" : "import"
    const body = stmt.slice(kw.length).trim()
    // split on commas at depth 0; but "using A: x, y, B: z" - package qualifier applies until new pkg colon
    // tokens: split by commas; each item either "Name", "Pkg: name", or "name" (continuing previous pkg)
    const items = body.split(",").map(s => s.trim()).filter(Boolean)
    let curPkg = ""
    for (const it of items) {
      const colon = it.indexOf(":")
      if (colon > 0) {
        curPkg = it.slice(0, colon).trim()
        const nm = it.slice(colon + 1).trim()
        const pkg = curPkg.split(".")[0]!.replace(/^\.+/, "") || curPkg
        pkgImports.set(pkg, [...(pkgImports.get(pkg) ?? []), { file: rel, pkg, line: i + 1 }])
        if (nm && /^[A-Za-z_\u00A1-\uFFFF][A-Za-z0-9_!]*$/.test(nm)) explicit.set(nm, [...(explicit.get(nm) ?? []), { pkg: curPkg, file: rel, line: i + 1 }])
      } else if (curPkg) {
        let pkg = curPkg.split(".")[0]!.replace(/^\.+/, "") || curPkg
        if (/^[A-Za-z_\u00A1-\uFFFF][A-Za-z0-9_!]*$/.test(it)) explicit.set(it, [...(explicit.get(it) ?? []), { pkg, file: rel, line: i + 1 }])
        pkgImports.set(pkg, [...(pkgImports.get(pkg) ?? []), { file: rel, pkg, line: i + 1 }])
      } else {
        // bare using/import module
        const pkg = it.split(".")[0]!.replace(/^\.+/, "")
        if (pkg) pkgImports.set(pkg, [...(pkgImports.get(pkg) ?? []), { file: rel, pkg, line: i + 1 }])
      }
    }
    i = j + 1
  }
}
fs.writeFileSync("validation/second-lanes/julia/_tmp-explicit-imports.json", JSON.stringify({explicit: Object.fromEntries(explicit), pkgImports: Object.fromEntries([...pkgImports.entries()].map(([k,v])=>[k,v.slice(0,12)]))}, null, 1))
console.log("files", files.length, "explicit names", explicit.size, "pkgs", pkgImports.size)

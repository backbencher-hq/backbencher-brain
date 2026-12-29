// verify-web-assoc.mts — HTML/CSS/SCSS (+ Vue/Svelte SFC) association bridge facts.
//
// The stack cluster `nextjs-fullstack` names html/css/scss, but the extractor had no arm for
// them: an html document emitted no bridge fact. This gate pins the carriers and the
// cross-family link, and the negative (a scheme/absolute URL or a comment yields nothing).
//
// Run: npx tsx script/xl/verify-web-assoc.mts
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { ASTEngine } from "../../src/ast/engine.ts"
import { extractBridgeFacts } from "../../src/ast/bridge-extract.ts"
import { bridgeFactRefusal, inferLanguageFromFile, pairBridgeFacts } from "../../src/ast/bridge-contract.ts"

let checks = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) console.log(`  ok: ${label}`)
  else { failures.push(detail ? `${label} — ${detail}` : label); console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

const factsOf = async (file: string, language: string, content: string): Promise<any[]> => {
  const t: any = await ASTEngine.parseTree(file, content)
  const facts = extractBridgeFacts({ language, filePath: file, content, tree: t.tree.rootNode })
  try { t.tree?.delete?.() } catch {}
  return facts
}

// 1. HTML document: link stylesheet + script src + srcset + icon.
const html = `<!doctype html><html><head><link rel="stylesheet" href="./site.css"><link rel="icon" href="./fav.ico"><script src="./app.js"></script></head><body><img src="./hero.png" srcset="./hero.webp 1x, ./hero2.webp 2x"></body></html>`
const hf = await factsOf("index.html", "html", html)
for (const want of ["./site.css", "./app.js", "./hero.png", "./hero.webp", "./hero2.webp", "./fav.ico"]) {
  check(`html emits import-path -> ${want}`, hf.some((f: any) => f.mechanism === "import-path" && f.to?.name === want), JSON.stringify(hf.map((f: any) => f.to?.name)))
}
check("html fact is valid under bridgeFactRefusal", hf.every((f: any) => bridgeFactRefusal(f) === null))
check("html fact sourceLanguage is html", hf.every((f: any) => f.sourceLanguage === "html"))

// 2. NEGATIVE: an absolute/protocol URL is not a project path.
const htmlNeg = `<html><head><link rel="stylesheet" href="https://cdn.example.com/a.css"><script src="//cdn.example.com/b.js"></script><img src="/abs.png"></head></html>`
const hn = await factsOf("neg.html", "html", htmlNeg)
check("html: scheme/protocol/absolute URLs yield no fact", hn.length === 0, JSON.stringify(hn.map((f: any) => f.to?.name)))

// 2b. NEGATIVE: <a href> / <area href> are hyperlinks (navigation), never a resource load.
const htmlAnchor = `<html><body><a href="./page.html">go</a><area href="./other.html"><link rel="stylesheet" href="./a.css"></body></html>`
const ha = await factsOf("anchor.html", "html", htmlAnchor)
check("html: <a href>/<area href> are hyperlinks, not resource facts", ha.length === 1 && ha[0].to?.name === "./a.css", JSON.stringify(ha.map((f: any) => f.to?.name)))

// 3. CSS + SCSS imports.
const css = `@import "./reset.css";\n.btn { color: red; }\n`
const cf = await factsOf("site.css", "css", css)
check("css @import emits import-path -> ./reset.css", cf.some((f: any) => f.mechanism === "import-path" && f.to?.name === "./reset.css"), JSON.stringify(cf))
const scss = `@use "./mixins";\n@import "theme";\n`
const sf = await factsOf("main.scss", "scss", scss)
check("scss @use emits import-path -> ./mixins", sf.some((f: any) => f.to?.name === "./mixins"), JSON.stringify(sf))
check("scss @import emits import-path -> theme", sf.some((f: any) => f.to?.name === "theme"), JSON.stringify(sf))
const fwd = await factsOf("fwd.scss", "scss", `@forward "./tokens";\n`)
check("scss @forward emits import-path -> ./tokens", fwd.some((f: any) => f.mechanism === "import-path" && f.to?.name === "./tokens"), JSON.stringify(fwd))
const cssNeg = `/* @import "./reset.css"; */\n.btn { color: red; }\n`
const cn = await factsOf("neg.css", "css", cssNeg)
check("css comment-only import yields no fact", cn.length === 0, JSON.stringify(cn))

// 4. Vue/Svelte SFC resource carriers.
const vue = `<template><img src="./hero.png"></template>\n<script src="./logic.js"></script>\n<style src="./theme.css" scoped></style>\n`
const vf = await factsOf("App.vue", "vue", vue)
for (const want of ["./logic.js", "./theme.css", "./hero.png"]) {
  check(`vue emits import-path -> ${want}`, vf.some((f: any) => f.to?.name === want), JSON.stringify(vf.map((f: any) => f.to?.name)))
}
check("vue fact sourceLanguage is vue", vf.every((f: any) => f.sourceLanguage === "vue"))
const sv = `<script src="./logic.js"></script>\n<img src="./a.png">\n`
const svf = await factsOf("App.svelte", "svelte", sv)
check("svelte emits import-path -> ./logic.js", svf.some((f: any) => f.to?.name === "./logic.js"), JSON.stringify(svf))

// 5. Cross-family pairing: html -> css and html -> js infer as different families and link.
check("inferLanguageFromFile maps html/css/js", inferLanguageFromFile("a.html") === "html" && inferLanguageFromFile("a.css") === "css" && inferLanguageFromFile("a.js") === "javascript")
const rows = [
  { id: "f1", language: "html", fact: { mechanism: "import-path", role: "imports", evidenceKind: "ast", certainty: "declared", from: { kind: "file", name: "index.html", file: "index.html" }, to: { kind: "file", name: "./site.css", file: "./site.css" }, sourceLanguage: "html" } },
  { id: "f2", language: "html", fact: { mechanism: "import-path", role: "imports", evidenceKind: "ast", certainty: "declared", from: { kind: "file", name: "index.html", file: "index.html" }, to: { kind: "file", name: "./app.js", file: "./app.js" }, sourceLanguage: "html" } },
] as any[]
const links = pairBridgeFacts(rows)
check("html -> css link forms", links.some((l: any) => l.defineLanguage === "html" && l.requestLanguage === "css"))
check("html -> javascript link forms", links.some((l: any) => l.defineLanguage === "html" && l.requestLanguage === "javascript"))

// 6. A short/arbitrary `Router()` alias is a route DEFINITION receiver in the two-plane
//    extractor (JA-041): `const r = Router(); r.get('/api/short', h)` must emit the route.
const routerJs = `const { Router } = require("express")
const r = Router()
function h(req, res) {}
r.get("/api/short", h)
`
const rf = await factsOf("router.js", "javascript", routerJs)
check("a short Router() alias is a definition receiver", rf.some((f: any) => f.mechanism === "http-contract" && f.role === "defines" && f.to?.name === "h"), JSON.stringify(rf.map((f: any) => `${f.role}:${f.from?.name}->${f.to?.name}`)))
for (const [label, src] of [
  ["require('express').Router()", `const r = require("express").Router()\nfunction h(req, res) {}\nr.get("/api/a", h)\n`],
  ["express.Router()", `const r = express.Router()\nfunction h(req, res) {}\nr.get("/api/b", h)\n`],
  ["imported Router()", `import { Router } from "express"\nconst r = Router()\nfunction h(req, res) {}\nr.get("/api/c", h)\n`],
  ["r.route().get() chain on the alias", `const r = Router()\nfunction h(req, res) {}\nr.route("/api/d").get(h)\n`],
] as const) {
  const f2 = await factsOf("alias.js", "javascript", src)
  check(`Router alias via ${label} emits the route definition`, f2.some((f: any) => f.mechanism === "http-contract" && f.role === "defines"), JSON.stringify(f2.map((f: any) => `${f.role}:${f.to?.name}`)))
}

console.log(`\n${checks - failures.length}/${checks} passed`)
if (failures.length > 0) { console.log(`FAILURES:\n  ${failures.join("\n  ")}`); process.exit(1) }
process.exit(0)

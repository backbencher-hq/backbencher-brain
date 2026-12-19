// Same as the .mts probe but PLAIN JS — no TypeScript at all, so tsx is not
// even in the pipeline. If this is flat under node, the trigger is the
// TypeScript-loading path, not web-tree-sitter.
import { Language, Parser } from "web-tree-sitter"
import { readFileSync, existsSync } from "node:fs"
const rss = () => Math.round(process.memoryUsage().rss / 1048576)
await Parser.init()
const files = ["a.ts","a.js","a.html","a.css","a.json","a.yaml","a.c","a.cpp","a.rs","a.go",
 "a.zig","A.java","a.kt","a.scala","a.groovy","a.py","a.rb","a.php","a.lua","a.pl","a.ex",
 "a.erl","a.hs","a.clj","a.swift","a.dart","a.cs","a.fs","a.r","a.sql","a.sh","a.ps1",
 "a.hcl","a.m","a.toml","a.xml","Makefile"]
const grammars = ["tree-sitter-typescript.wasm","tree-sitter-python.wasm","tree-sitter-go.wasm",
 "tree-sitter-rust.wasm","tree-sitter-c.wasm","tree-sitter-cpp.wasm","tree-sitter-java.wasm",
 "tree-sitter-ruby.wasm","tree-sitter-lua.wasm","tree-sitter-json.wasm"]
const avail = grammars.filter(g => existsSync(`wasm/${g}`))
console.log(`plain-js start rss=${rss()}MB grammars=${avail.length}`)
for (let pass = 1; pass <= 3; pass++) {
  for (const g of avail) {
    try {
      const lang = await Language.load(`wasm/${g}`)
      const p = new Parser(); p.setLanguage(lang); p.parse("x=1"); p.delete()
    } catch (e) { console.log("err", g, e.message) }
  }
  console.log(`plain-js pass ${pass} rss=${rss()}MB`)
}
console.log("DONE plain-js")

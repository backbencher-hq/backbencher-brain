// Hypothesis: OOM depends on grammar-load count + indexing in one process.
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { parseForSafety } from "../../../../src/ast/safety-primitives"
import { getProjectId } from "../../../../src/cli/index"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"

// Preload every grammar the gate touches (this is what the unit half does).
const files = ["a.ts","a.js","a.html","a.css","a.json","a.yaml","a.c","a.cpp","a.rs","a.go",
 "a.zig","A.java","a.kt","a.scala","a.groovy","a.py","a.rb","a.php","a.lua","a.pl","a.ex",
 "a.erl","a.hs","a.clj","a.swift","a.dart","a.cs","a.fs","a.r","a.sql","a.sh","a.ps1",
 "a.hcl","a.m","a.toml","a.xml","Makefile"]
for (const f of files) { try { await parseForSafety(f, "x=1") } catch {} }
console.log(`preloaded ${files.length} grammars`)

const root = mkdtempSync(path.join(tmpdir(), "bb-e3-body-"))
mkdirSync(path.join(root, "src"), { recursive: true })
writeFileSync(path.join(root, "src", "app.ts"), `export function target(): number {\n  const s = "}"\n  return 1\n}\n`)
const projectId = getProjectId(root)
console.log("indexing...")
await indexProjectParallel(projectId, root, {})
console.log("INDEXED OK — no OOM")

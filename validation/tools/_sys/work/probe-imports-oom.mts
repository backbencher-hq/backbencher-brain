// Hypothesis: importing the gate's full set + running the unit loop + indexing OOMs.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { getProjectId } from "../../../../src/cli/index"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"
import { BrainDatabase } from "../../../../src/brain/database"
import { executeEdit } from "../../../../src/intelligence/edit/edit-engine"
import { parseForSafety } from "../../../../src/ast/safety-primitives"
console.log("imports ok; BrainDatabase:", typeof BrainDatabase, "executeEdit:", typeof executeEdit)
const files = ["a.ts","a.py","a.go","a.rs","a.c","a.cpp","a.java","a.kt","a.swift","a.dart","a.cs","a.fs","a.rb","a.php","a.lua","a.pl","a.ex","a.erl","a.hs","a.clj","a.r","a.sql","a.sh","a.ps1","a.hcl","a.m","a.toml","a.xml","Makefile","a.js","a.html","a.css","a.json","a.yaml","a.zig","a.scala","a.groovy"]
for (const f of files) { try { await parseForSafety(f, "x=1") } catch {} }
console.log("parsed all")
const root = mkdtempSync(path.join(tmpdir(), "bb-e3-body-"))
mkdirSync(path.join(root, "src"), { recursive: true })
writeFileSync(path.join(root, "src", "app.ts"), `export function target(): number {\n  const s = "}"\n  return 1\n}\n`)
const projectId = getProjectId(root)
await indexProjectParallel(projectId, root, {})
console.log("indexed")
await executeEdit(root, projectId, { mode: "insert", targetSymbolName: "target", filePath: "src/app.ts", position: "inside-bottom", newContent: "const atEnd = true", format: false } as any)
console.log("EDIT OK — no OOM")

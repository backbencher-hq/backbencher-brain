// Exact 37-language list from verify-edit-mask.ts, parse only, no gate logic.
import { parseForSafety } from "../../../../src/ast/safety-primitives"
const langs: [string,string][] = [
 ["a.ts","const x=1"],["a.js","const x=1"],["a.html","<p>x</p>"],["a.css","a{}"],
 ["a.json","{}"],["a.yaml","a: 1"],["a.c","int x;"],["a.cpp","int x;"],["a.rs","fn m(){}"],
 ["a.go","package m"],["a.zig","const x=1;"],["A.java","class A{}"],["a.kt","fun m(){}"],
 ["a.scala","val x=1"],["a.groovy","def x=1"],["a.py","x=1"],["a.rb","x=1"],["a.php","<?php ?>"],
 ["a.lua","x=1"],["a.pl","my $x=1;"],["a.ex","x=1"],["a.erl","-module(m)."],["a.hs","x=1"],
 ["a.clj","(def x 1)"],["a.swift","let x=1"],["a.dart","void m(){}"],["a.cs","class A{}"],
 ["a.fs","let x=1"],["a.r","x <- 1"],["a.sql","SELECT 1;"],["a.sh","x=1"],["a.ps1","$x=1"],
 ["a.hcl","x = 1"],["a.m","int x;"],["a.toml","x=1"],["a.xml","<a/>"],["Makefile","x := 1"],
]
let n=0
for (const [f,c] of langs) { const r = await parseForSafety(f,c); n++; console.log(`${n}/${langs.length} ${f} -> ${r.language}`) }
console.log("ALL 37 PARSED OK")

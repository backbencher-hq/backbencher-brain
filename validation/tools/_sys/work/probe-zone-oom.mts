// Isolate the Node-24 OOM: parse many languages in one process, no gate logic.
import { parseForSafety } from "../../../../src/ast/safety-primitives"
const langs = [
  { file: "a.ts", code: "const x=1" }, { file: "a.js", code: "const x=1" },
  { file: "a.py", code: "x=1" }, { file: "a.go", code: "package m" },
  { file: "a.rs", code: "fn m(){}" }, { file: "a.rb", code: "x=1" },
  { file: "a.java", code: "class A{}" }, { file: "a.c", code: "int x;" },
  { file: "a.cpp", code: "int x;" }, { file: "a.cs", code: "class A{}" },
  { file: "a.php", code: "<?php ?>" }, { file: "a.kt", code: "fun m(){}" },
  { file: "a.swift", code: "let x=1" }, { file: "a.scala", code: "val x=1" },
  { file: "a.dart", code: "void m(){}" }, { file: "a.lua", code: "x=1" },
  { file: "a.pl", code: "my $x=1;" }, { file: "a.sh", code: "x=1" },
  { file: "a.sql", code: "SELECT 1;" }, { file: "a.html", code: "<p>x</p>" },
  { file: "a.css", code: "a{}" }, { file: "a.json", code: "{}" },
  { file: "a.yaml", code: "a: 1" }, { file: "a.toml", code: "a=1" },
  { file: "a.xml", code: "<a/>" }, { file: "a.md", code: "# x" },
  { file: "a.ex", code: "x=1" }, { file: "a.hs", code: "x=1" },
  { file: "a.clj", code: "(def x 1)" }
]
let n = 0
for (const l of langs) {
  const r = await parseForSafety(l.file, l.code)
  n++
  console.log(`${n}/${langs.length} ${l.file} -> ${r.language}`)
}
console.log("ALL PARSED OK")

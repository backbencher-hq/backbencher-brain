// FALSIFIER for the php constant-concatenation fix (R7).
//
// `require_once ROOT_PATH . 'app/vendor_config.php'` published `part_of -> "ROOT_PATHapp/vendor_config.php"`:
// a constant's SPELLING glued to a string literal, naming nothing in any filesystem.
//
//   exit 0 = all pass · exit 1 = a check failed
import { ASTEngine } from "../../../src/ast/engine"

const fixture = `<?php
$vendorConfig = require_once ROOT_PATH . 'app/vendor_config.php';
$other = require_once __DIR__ . '/relative.php';
$plain = require_once __DIR__;
$literal = require_once 'plain/path.php';
`
const out: any = await ASTEngine.parseFile("/tmp/php-concat-fixture.php", fixture)
const partOf = (out?.relationships ?? []).filter((r: any) => String(r.type) === "part_of").map((r: any) => String(r.target))

let failed = 0
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
  if (!ok) failed++
}

console.log(`part_of targets: ${JSON.stringify(partOf)}`)
check(
  "1 no target glues a constant's spelling to a literal",
  !partOf.some((t) => t.includes("ROOT_PATH")),
  partOf.filter((t) => t.includes("ROOT_PATH")).join(","),
)
// THE CONTROLS: a magic constant still composes (its value IS a path), and a plain literal still publishes
check(
  "2 `__DIR__ . '/relative.php'` still composes",
  partOf.some((t) => t === "__DIR__/relative.php"),
  JSON.stringify(partOf),
)
check("3 a plain literal path still publishes", partOf.some((t) => t === "plain/path.php"), JSON.stringify(partOf))
check("4 a bare `__DIR__` still publishes", partOf.some((t) => t === "__DIR__"), JSON.stringify(partOf))

console.log(failed === 0 ? "\nPASS (4/4)" : `\nFAIL (${failed}/4)`)
process.exit(failed === 0 ? 0 : 1)

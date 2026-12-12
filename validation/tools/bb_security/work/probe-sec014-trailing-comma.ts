// A/B on ONE variable: does a TRAILING COMMA in a multi-line `path.join(...)`
// change the SEC-004 repo-owned-path verdict?
//
// `isRepositoryOwnedPath` splits `path.join(...)` on top-level commas and
// requires EVERY part to be owned. A multi-line call written the way prettier
// formats it — one argument per line with a trailing comma before the closing
// paren — produces a final EMPTY part, and an empty string is not an owned path.
//
// This probe holds the path constant and changes nothing but the comma, so the
// verdict difference can only come from the comma.
import { analyzeSymbol } from "../../../../src/intelligence/security/rebuild/engine"

function source(body: string): string {
  return body
}

const TEMPLATE = (declaration: string, readLine: string): string => `
const REPO_ROOT = path.join(__dirname, '..');
${declaration}

async function runner(pool) {
  ${readLine}
  await pool.query(payload);
}
`

const VARIANTS: Array<{ label: string; declaration: string; readLine: string }> = [
  {
    label: "single-line path.join, NO trailing comma",
    declaration: `const MIGRATION = path.join(REPO_ROOT, 'supabase', 'migrations', '003.sql');`,
    readLine: `const payload = fs.readFileSync(MIGRATION, 'utf8');`,
  },
  {
    label: "multi-line path.join, NO trailing comma",
    declaration: `const MIGRATION = path.join(
  REPO_ROOT,
  'supabase',
  'migrations',
  '003.sql'
);`,
    readLine: `const payload = fs.readFileSync(MIGRATION, 'utf8');`,
  },
  {
    label: "multi-line path.join, WITH trailing comma (prettier default)",
    declaration: `const MIGRATION = path.join(
  REPO_ROOT,
  'supabase',
  'migrations',
  '003.sql',
);`,
    readLine: `const payload = fs.readFileSync(MIGRATION, 'utf8');`,
  },
]

let failures = 0
for (const v of VARIANTS) {
  const text = TEMPLATE(v.declaration, v.readLine)
  const leads = analyzeSymbol(
    { language: "javascript", source: text, file: "case.js", symbolId: "", symbolLine: 1 },
    { fileScope: text },
  ) as any[]
  const sql = leads.filter((l) => l.vulnerability === "sql_injection")
  const cleared = sql.length === 0
  console.log(`${cleared ? "owned (no lead)" : "LEAD          "}  ${v.label}  -> sql_injection=${sql.length}`)
  if (v.label.includes("WITH trailing comma")) {
    if (!cleared) {
      failures++
      console.log(`    ^^ the trailing comma alone re-introduces the false positive`)
    }
  } else if (!cleared) {
    failures++
    console.log(`    ^^ unexpected: this shape has no trailing comma and must be owned`)
  }
}

console.log("")
console.log(failures === 0 ? "NO DIFFERENCE" : `TRAILING-COMMA DEFECT REPRODUCED (${failures} arm(s) wrong)`)
process.exit(failures === 0 ? 0 : 1)

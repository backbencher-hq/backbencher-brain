// SEC-005: a process-spawn's OPTIONS object is not a command.
// POSITIVES (no lead): argv is constant, options carry env/cwd/input.
// NEGATIVE controls (MUST still lead): tainted program, tainted argv entry.
import { analyzeSymbol } from "../../../../src/intelligence/security/rebuild/engine"

const CASES = [
  { id: "const-argv-env-options", expectLead: false,
    src: `function child() {\n  return spawn('npx', ['next', 'start'], { cwd: W, env: process.env, stdio: 'inherit' });\n}\n` },
  { id: "execFile-options-env", expectLead: false,
    src: `function sortedComms(a, b) {\n  const env = { ...process.env, LC_ALL: "C" };\n  execFileSync("sort", ["-o", a, a], { env });\n}\n` },
  { id: "spawnSync-input-option", expectLead: false,
    src: `function localPsql(db, sql, file) {\n  return spawnSync("docker", ["exec", db], { input: file ? readFileSync(file) : undefined });\n}\n` },
  { id: "NEG tainted-program", expectLead: true,
    src: `function h(req) {\n  const cmd = req.query.cmd;\n  return exec(cmd);\n}\n` },
  { id: "NEG tainted-argv-entry", expectLead: true,
    src: `function h(req) {\n  return execFile("ls", [req.query.dir]);\n}\n` },
  // exec/execSync take (SHELL_STRING, options); argument 1 is ALWAYS the options
  // object and never an argv array, so it cannot carry a command. Found as a
  // RESIDUAL false positive in the corpus AFTER the first SEC-005 fix.
  { id: "execSync-options-only", expectLead: false,
    src: `function sh(cmd) {\n  return execSync(\`\${cmd} 2>&1\`, { cwd: ROOT, env: { ...process.env } });\n}\n` },
  { id: "exec-options-only", expectLead: false,
    src: `function sh(cmd) {\n  return exec(cmd, { env: { ...process.env } });\n}\n` },
  { id: "NEG exec-tainted-shell", expectLead: true,
    src: `function h(req) {\n  const c = req.query.cmd;\n  return exec(c);\n}\n` },
  { id: "NEG tainted-shell-string", expectLead: true,
    src: `function h(req) {\n  const dir = req.query.dir;\n  return spawn("sh", ["-c", "ls " + dir]);\n}\n` },
]

let fail = 0
for (const c of CASES) {
  const leads = analyzeSymbol({ language: "javascript", source: c.src, symbolId: "s", file: "f.js" }, {})
  const got = leads.length > 0
  const ok = got === c.expectLead
  if (!ok) fail++
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${c.id.padEnd(24)} expected=${c.expectLead ? "lead" : "no-lead"} got=${got ? "lead(" + leads.length + ")" : "no-lead"}`)
}
console.log(`\nSEC-005: ${CASES.length - fail}/${CASES.length} cases as expected`)
process.exit(fail === 0 ? 0 : 1)

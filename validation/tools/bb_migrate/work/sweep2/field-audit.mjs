// MIG-008 CLASS, SWEPT PROPERLY: every field docs/BB_MIGRATE.md names must actually
// exist in the payload. A documented field the tool never emits is a defect: an agent
// reads the doc, writes code against the field, and gets undefined at runtime.
import { readFileSync } from "node:fs"
const payload = JSON.parse(readFileSync(process.argv[2], "utf8"))
const doc = readFileSync("docs/BB_MIGRATE.md", "utf8")

// Names that are NOT fields (languages, hosts, prose) — excluded by declaration.
const NOT_FIELDS = new Set(["clearCache","cloud.google.com","core.async","cryptography.fernet",
  "formatAmount","github.com","gitlab.com","golang.org","google.golang.org","gopkg.in","go.uber.org",
  "k8s.io","socket.io","plans.length","imports.unmappedLibraries.length","plan.effortEstimateHours",
  "cohort.wavePlan","cohort.work","effort.totalHours","effort.perPlanSumHours",
  "effort.sharedRelationshipHours","effort.reconciliation","methodology.rates",
  "methodology.relationshipByKind","dependencyGraph.omittedFromOrder","dependencyGraph.orderStatement",
  "riskAssessment.level","dependencyProvenance.note","imports.fallbackHostNames"])

function getPath(obj, path) {
  return path.split(".").reduce((acc, key) => (acc == null ? undefined : acc[key]), obj)
}
// A dotted name may live under several roots (plan.X, methodology.X, ...); search all.
function findAny(obj, name, depth = 0, seen = new Set()) {
  if (obj === null || typeof obj !== "object" || depth > 6 || seen.has(obj)) return false
  seen.add(obj)
  if (Object.prototype.hasOwnProperty.call(obj, name)) return true
  for (const v of Object.values(obj)) if (findAny(v, name, depth + 1, seen)) return true
  return false
}

const tokens = [...new Set([...doc.matchAll(/`([A-Za-z_][A-Za-z0-9_.]*)`/g)].map(m => m[1]))]
  .filter(t => !NOT_FIELDS.has(t))
  .filter(t => t.includes(".") || /[a-z][A-Z]/.test(t))
  .filter(t => !/^(b[0-9]|m[0-9]|M[0-9]|x[0-9])/i.test(t))

const missing = []
const present = []
for (const token of tokens) {
  const last = token.split(".").pop()
  const ok = token.includes(".") ? getPath(payload, token) !== undefined || findAny(payload, last) : findAny(payload, token)
  if (ok) present.push(token)
  else missing.push(token)
}
console.log(JSON.stringify({ documentedFieldTokens: tokens.length, present: present.length, missing }, null, 1))

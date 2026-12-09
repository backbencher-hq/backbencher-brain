// Separate the DECLARED cyclic conflation from a real scheduling defect.
// Docs: "A cycle cannot be split, so its members are collected into one trailing
// wave." So intra-trailing-wave violations are by design. A violation that involves
// a NON-cycle member, or crosses two acyclic waves, is a real defect.
import { generateMigrationPlans } from "../../../../src/intelligence/migration/migration-engine"
const [projectId, tl, value] = [process.argv[2], process.argv[3] ?? "rust", process.argv[4] ?? "session"]
const r = await generateMigrationPlans(projectId, { symbolNames: [], paths: [value], targetLanguage: tl })
const cycleMembers = new Set(r.dependencyGraph.cycles.flat())
const waveOf = new Map<string, number>()
for (const w of r.cohort.wavePlan) for (const s of w.symbols) waveOf.set(s.name, w.wave)
const lastWave = r.cohort.wavePlan.length - 1
let inTrailingWave = 0, crossWaveAcyclic = 0, acyclicMemberInvolved = 0
const real: string[] = []
for (const e of r.dependencyGraph.edges) {
  const dw = waveOf.get(e.dependency), ew = waveOf.get(e.dependent)
  if (dw === undefined || ew === undefined || dw < ew) continue
  const bothTrailing = dw === lastWave && ew === lastWave
  if (bothTrailing && cycleMembers.has(e.dependency) && cycleMembers.has(e.dependent)) { inTrailingWave++; continue }
  if (dw === ew) { acyclicMemberInvolved++; if (real.length < 8) real.push(`SAME WAVE w${dw}: ${e.dependency} -> ${e.dependent} (cycleMembers: ${cycleMembers.has(e.dependency)}/${cycleMembers.has(e.dependent)})`) }
  else { crossWaveAcyclic++; if (real.length < 8) real.push(`CROSS WAVE w${dw} < w${ew}: ${e.dependency} -> ${e.dependent}`) }
}
console.log(JSON.stringify({ lastWave, declaredCyclicIntraWave: inTrailingWave, realDefectsSameWave: acyclicMemberInvolved,
  realDefectsCrossWave: crossWaveAcyclic, samples: real }, null, 2))

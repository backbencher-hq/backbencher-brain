// Author: Muhammad Ishaq Khan
// GRPH-002 residual probe: the vocabulary check accepts ALIASES, but the SQL
// binds the RAW spelling. Does `relationshipTypes: ["call"]` come back as
// "searched, nothing found" while `["calls"]` finds edges?
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { getProjectId } from "../../../../src/cli/index"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"

const SRC =
  "export function gamma(): number { return 1 }\n" +
  "export function alpha(): number {\n  return gamma() + 1\n}\n"

async function main(): Promise<number> {
  const dir = mkdtempSync(path.join(tmpdir(), "grph002-"))
  mkdirSync(path.join(dir, "src"), { recursive: true })
  writeFileSync(path.join(dir, "src", "chain.ts"), SRC)
  const projectId = getProjectId(dir)
  await indexProjectParallel(projectId, dir, {})
  const raw = await (await import("../../../../src/brain/database")).BrainDatabase.getRawInstance(projectId, { readonly: true })

  const probe = async (rt: string[]) => {
    const r: any = await graphTraversal(projectId, "gamma", {
      direction: "callers", maxDepth: 1, relationshipTypes: rt,
    } as any)
    return { rt, callers: r.totalCallers ?? r.callers?.length, used: r.summary?.relationshipTypesUsed ?? r.relationshipTypesUsed, reasons: r.truncationReasons }
  }
  console.log("stored kinds:", (raw.prepare("SELECT relationship_type t, COUNT(*) n FROM brain_relationship WHERE project_id=? GROUP BY 1").all(projectId) as any[]))
  console.log("\ncanonical :", JSON.stringify(await probe(["calls"])))
  console.log("alias      :", JSON.stringify(await probe(["call"])))
  console.log("alias use  :", JSON.stringify(await probe(["use"])))
  try {
    console.log("bogus      :", JSON.stringify(await probe(["knex"])))
  } catch (e: any) {
    console.log("bogus      : REFUSED ->", String(e.message).slice(0, 90))
  }
  return 0
}
main().then((c) => process.exit(c)).catch((e) => { console.error(e); process.exit(1) })

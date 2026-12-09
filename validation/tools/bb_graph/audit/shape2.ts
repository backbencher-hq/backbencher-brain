import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = "<corpus-root>/bb_tests/repositories/gql-gqlgen/graphql"
async function main() {
  const r: any = await graphTraversal(getProjectId(DIR), "New", { maxDepth: 1 })
  console.log("TOP KEYS:", Object.keys(r).sort().join(", "))
  console.log("SUMMARY KEYS:", Object.keys(r.summary ?? {}).sort().join(", "))
  console.log("rootResolution:", JSON.stringify(r.rootResolution))
  console.log("rootMatch:", JSON.stringify(r.rootMatch))
  process.exit(0)
}
main()

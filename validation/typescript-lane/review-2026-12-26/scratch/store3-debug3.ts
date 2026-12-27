import { readdirSync } from "node:fs"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
const dirs = readdirSync("/tmp").filter((d) => d.startsWith("s3-da-")).sort().slice(-2)
for (const d of dirs) {
  const base = join("/tmp", d)
  const projects = readdirSync(join(base, "data", "projects"))
  const db = join(base, "data", "projects", projects[0]!, "brain.db")
  console.log("==", d)
  console.log(execFileSync("sqlite3", [db, "SELECT relationship_type || ' | ' || target_external || ' | ' || COALESCE(substr(target_symbol_id,length(project_id)+2),'NULL') || ' | ' || COALESCE(json_extract(metadata,'$.importedBinding.specifier'),'-') || ' | ' || COALESCE(json_extract(metadata,'$.bindingBasis'),'-') FROM brain_relationship WHERE relationship_type IN ('calls','imports');"], { encoding: "utf8" }))
}

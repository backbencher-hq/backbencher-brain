// For a unique-name false positive, is there ANY stored row from the using file to it?
// If the using file has edges at all but none to this class, the analyzer omitted the
// reference. That names the defect precisely: a MISSING EDGE, not a wrong verdict.
process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const cases = [
  ["OrderColors","lib/theme/theme_colors.dart","lib/theme/app_theme.dart"],
  ["CleanColors","lib/theme/theme_colors.dart","lib/theme/app_theme.dart"],
  ["PcSnackBar","lib/ui/widgets/common/pc_snackbar.dart","lib/features/orders/ui/screens/cart_screen.dart"],
  ["PhoneNumberHelper","lib/utils/phone_number_helper.dart","lib/ui/widgets/registration/business_registration_form_controller.dart"],
  ["FmsComsFeatures","lib/features/coms/fms_coms_features.dart","lib/main.dart"],
] as const
for (const [name, declFile, useFile] of cases) {
  const d = db.prepare(`SELECT s.id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.name=? AND f.relative_path=?`).get(PROJ,name,declFile) as any
  const edgesFromUse = db.prepare(`SELECT COUNT(*) n FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id WHERE r.project_id=? AND f.relative_path=?`).get(PROJ,useFile) as any
  const toIt = d ? db.prepare(`SELECT COUNT(*) n FROM brain_relationship r WHERE r.project_id=? AND r.target_symbol_id=?`).get(PROJ,d.id) as any : {n:0}
  const viaExt = db.prepare(`SELECT COUNT(*) n FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_file f ON f.id=s.file_id WHERE r.project_id=? AND f.relative_path=? AND r.target_external LIKE ?`).get(PROJ,useFile,`%${name}%`) as any
  console.log(`${name.padEnd(20)} declInIndex=${d?"YES":"NO "} edgesFromUseFile=${String(edgesFromUse.n).padStart(5)} incomingToDecl=${String(toIt.n).padStart(3)} rowsFromUseFileNamingIt=${viaExt.n}`)
}

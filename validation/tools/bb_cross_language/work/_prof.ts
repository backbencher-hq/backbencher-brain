import Database from "better-sqlite3"
const DB="<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db"
const P="7baab08fedaf7aa67a927f3908243a282e890c15"
const db=new Database(DB,{readonly:true})
const t=(label:string,sql:string,p:any[])=>{const s=db.prepare(sql);const v=s.get(...p);const t0=process.hrtime.bigint();for(let i=0;i<2;i++)s.get(...p);console.log(`${label}: ${(Number(process.hrtime.bigint()-t0)/1e6/2).toFixed(0)} ms ->`, JSON.stringify(v))}

// Only the symbols that actually appear in relationship rows need a language.
const CTE=`WITH used(id) AS MATERIALIZED (
   SELECT source_symbol_id AS id FROM brain_relationship WHERE project_id = ?
   UNION SELECT target_symbol_id FROM brain_relationship WHERE project_id = ?
 ), symlang AS MATERIALIZED (
   SELECT s.id AS id, lower(f.language) AS lang
     FROM used u JOIN brain_symbol s ON s.id = u.id JOIN brain_file f ON f.id = s.file_id
    WHERE f.language IS NOT NULL
 )
 SELECT COUNT(*) AS c FROM brain_relationship r
   JOIN symlang a ON a.id = r.source_symbol_id
   JOIN symlang b ON b.id = r.target_symbol_id
  WHERE r.project_id = ? AND COALESCE(r.is_cross_language,0) = 0 AND a.lang <> b.lang`
t("CTE MATERIALIZED", CTE, [P,P,P])
db.close()

import Database from "better-sqlite3"
const db=new Database(process.env.DB,{readonly:true})
const P="4c7590f1cba319aac298a50453c0ec440f2dc857"
// find directories whose symbols have NO internal cycle: cheap proxy = few edges
const dirs=db.prepare(`SELECT DISTINCT substr(relative_path,1,instr(relative_path,'/')-1) d FROM brain_file WHERE project_id=? AND relative_path LIKE '%/%'`).all(P).map(r=>r.d)
console.log('dirs:',dirs.length, dirs.slice(0,15).join(' '))
db.close()

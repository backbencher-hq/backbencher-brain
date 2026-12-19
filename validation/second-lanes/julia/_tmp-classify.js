const fs=require("fs");
const stage=".tmp-julia-stage";
const rows=JSON.parse(fs.readFileSync("validation/second-lanes/julia/_tmp-rows.json","utf8"));
const rv=JSON.parse(fs.readFileSync("validation/second-lanes/julia/_tmp-rvocab.json","utf8"));
const out={};
const byClass=new Map();
function assign(r,cause,ev){ if(byClass.has(r.id)) return; byClass.set(r.id,{cause,ev}); }
// ---- corpus files
const allFiles=[];
(function walk(d,rel){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=d+"/"+e.name;const rr=rel?rel+"/"+e.name:e.name;if(e.isDirectory()){if(e.name!==".git")walk(p,rr)}else if(e.name.endsWith(".jl"))allFiles.push(rr)}})(stage,"");
const linesOf=new Map(); for(const f of allFiles){linesOf.set(f,fs.readFileSync(stage+"/"+f,"utf8").split("\n"))}
// ---- project parsing
function parseProj(p){const o={deps:new Set(),extras:new Set(),weakdeps:new Set(),name:null};let sec="";for(const l of fs.readFileSync(stage+"/"+p,"utf8").split("\n")){const s=l.trim();if(!s||s.startsWith("#"))continue;if(s.startsWith("[")&&s.endsWith("]")){sec=s.slice(1,-1).trim().toLowerCase();continue}if(s.includes("=")&&(sec==="deps"||sec==="extras"||sec==="weakdeps")){const k=s.split("=")[0].trim();if(k&&/[A-Za-z_]/.test(k[0]))o[sec].add(k)}else if(sec===""&&s.startsWith("name")){const q=s.indexOf('"');const q2=s.indexOf('"',q+1);if(q>=0&&q2>q)o.name=s.slice(q+1,q2)}}return o}
const projFiles=allFiles.filter(f=>f.endsWith("Project.toml")); // allFiles only .jl! need separate scan

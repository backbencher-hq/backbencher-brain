const {execFileSync}=require("child_process");
const fs=require("fs");
const U="<corpus-root>/bb_tests/repositories/julia";
const show=(p)=>execFileSync("git",["-C",U,"show","HEAD:"+p],{encoding:"utf8",maxBuffer:128<<20});
function isId(c){return c&&((c>="A"&&c<="Z")||(c>="a"&&c<="z")||(c>="0"&&c<="9")||c==="_"||c==="!")}
const vocab=new Map();
function add(n,src,file,line,snippet,rule){ if(!n||vocab.has(n))return; vocab.set(n,{name:n,source:src,file,line,snippet:String(snippet).trim().slice(0,240),rule}) }
const boot=show("base/boot.jl").split("\n");
for(let i=0;i<boot.length;i++){const t=boot[i].trim();if(!t.startsWith("#"))continue;let r=t;while(r.startsWith("#")){r=r.slice(1)}r=r.trim();
 for(const kw of ["mutable struct ","abstract type ","primitive type ","struct ","const "]){if(r.startsWith(kw)){let s=r.slice(kw.length).trim();let k=0;while(k<s.length&&isId(s[k]))k++;const nm=s.slice(0,k);if(nm){add(nm,"boot.jl-commented","base/boot.jl",i+1,boot[i],"commented declaration in base/boot.jl");break}}}}
const bc=show("src/builtins.c").split("\n");
for(let i=0;i<bc.length;i++){const t=bc[i].trim();if(!t.startsWith("add_builtin("))continue;const q1=t.indexOf('"');if(q1<0)continue;const q2=t.indexOf('"',q1+1);if(q2<0)continue;add(t.slice(q1+1,q2),"builtins.c:add_builtin","src/builtins.c",i+1,bc[i],"add_builtin(\"<name>\") registration")}
const bp=show("src/builtin_proto.h").split("\n");
for(let i=0;i<bp.length;i++){const t=bp[i].trim();if(!t.startsWith("XX("))continue;const q1=t.indexOf('"');if(q1<0)continue;const q2=t.indexOf('"',q1+1);if(q2<0)continue;add(t.slice(q1+1,q2),"builtin_proto.h:JL_BUILTIN_FUNCTIONS","src/builtin_proto.h",i+1,bp[i],"JL_BUILTIN_FUNCTIONS entry")}
const it=show("src/intrinsics.h").split("\n");
for(let i=0;i<it.length;i++){const t=it[i].trim();for(const pre of ["ADD_I(","ALIAS(","ADD_HIDDEN("]){if(t.startsWith(pre)){let s=t.slice(pre.length);let k=0;while(k<s.length&&isId(s[k]))k++;const nm=s.slice(0,k);if(nm)add(nm,"intrinsics.h:INTRINSICS","src/intrinsics.h",i+1,it[i],pre.slice(0,-1)+" intrinsic registration");break}}}
const jt=show("src/jltypes.c").split("\n");
for(let i=0;i<jt.length;i++){const l=jt[i];let x=0;while(true){const at=l.indexOf('jl_symbol("',x);if(at<0)break;const e=l.indexOf('"',at+11);if(e<0)break;const nm=l.slice(at+11,e);if(nm)add(nm,"jltypes.c:jl_symbol","src/jltypes.c",i+1,l,"jl_symbol(\"<name>\") core type/name symbol");x=e+1}}
const rv=JSON.parse(fs.readFileSync("validation/second-lanes/julia/_tmp-rvocab.json","utf8"));
const rowLeaves=Object.keys(rv.sources);
const missing=rowLeaves.filter(n=>!vocab.has(n));
console.log("extracted",vocab.size,"rowLeaves",rowLeaves.length,"missing",missing.length, missing.join(" "));
const entries=[...vocab.values()];
fs.writeFileSync("validation/second-lanes/julia/_tmp-rvprov.json",JSON.stringify({commit:"63912639992190c6f56ad13286f292186513ab19",note:"C sources are NOT in the staged corpus (.tmp-julia-stage); provenance lines were extracted from the upstream checkout at the commit the corpus was staged from.",entries},null,1));

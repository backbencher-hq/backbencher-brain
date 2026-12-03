#!/bin/bash
# Read-only measurement of embedding coverage. Usage: measure.sh <label>
DB='file:/home/ishaq2321/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro'
P='1d3d57103be91b8f9716d70199fe28a3f39245d9'
LABEL="${1:-current}"
python3 - "$DB" "$P" "$LABEL" <<'PY'
import sqlite3,sys,json,datetime
db,p,label=sys.argv[1],sys.argv[2],sys.argv[3]
c=sqlite3.connect(db,uri=True)
q=lambda s,*a:c.execute(s,a).fetchall()
one=lambda s,*a:c.execute(s,a).fetchone()[0]
out={"label":label,"measured_at":datetime.datetime.now().astimezone().isoformat()}
out["total_symbols"]=one("select count(*) from brain_symbol")
out["symbols_with_source_text"]=one("select count(*) from brain_symbol where source_text is not null and length(source_text)>0")
out["project_row_symbols"]=one("select count(*) from brain_symbol where project_id=?",p)
out["embeddings_by_model"]={m:{"rows":n,"distinct_symbols":d} for m,n,d in q(
 "select embedding_model,count(*),count(distinct entity_id) from brain_semantic_embedding group by 1 order by 2 desc")}
out["nemotron_rows"]=one("select count(*) from brain_semantic_embedding where embedding_model='nvidia/nemotron-3.5-embed-8b'")
out["tfidf_rows"]=one("select count(*) from brain_semantic_embedding where embedding_model='tfidf-v1'")
out["local_word_vectors_v3_rows"]=one("select count(*) from brain_semantic_embedding where embedding_model like '%local-word-vector%'")
out["foreign_model_rows"]=one("select count(*) from brain_semantic_embedding where embedding_model!='nvidia/nemotron-3.5-embed-8b'")
out["orphan_rows_all"]=one("select count(*) from brain_semantic_embedding e where not exists(select 1 from brain_symbol s where s.id=e.entity_id)")
out["orphan_rows_nemotron"]=one("select count(*) from brain_semantic_embedding e where e.embedding_model='nvidia/nemotron-3.5-embed-8b' and not exists(select 1 from brain_symbol s where s.id=e.entity_id)")
out["pending_code_query"]=one("""select count(*) from brain_symbol s
 left join brain_semantic_embedding e on e.project_id=s.project_id and e.entity_id=s.id and e.embedding_model='nvidia/nemotron-3.5-embed-8b'
 where e.entity_id is null""")
out["pending_source_text_nonnull_only"]=one("""select count(*) from brain_symbol s
 left join brain_semantic_embedding e on e.project_id=s.project_id and e.entity_id=s.id and e.embedding_model='nvidia/nemotron-3.5-embed-8b'
 where e.entity_id is null and s.source_text is not null""")
denom=out["total_symbols"]
out["coverage_pct_of_all_symbols"]=round(100.0*out["nemotron_rows"]/denom,2) if denom else 0.0
denom2=out["symbols_with_source_text"]
out["coverage_pct_of_source_text_population"]=round(100.0*out["nemotron_rows"]/denom2,2) if denom2 else 0.0
out["blank_vector_rows"]={m:n for m,n in q(
 "select embedding_model,count(*) from brain_semantic_embedding where embedding_vector='' and (embedding_blob is null or length(embedding_blob)=0) group by 1")}
out["vector_dims"]={f"{m}/{d}":n for m,d,n in q(
 "select embedding_model,vector_dimension,count(*) from brain_semantic_embedding group by 1,2")}
print(json.dumps(out,indent=2))
PY

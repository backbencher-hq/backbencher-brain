// (c) NEGATIVE CONTROLS for the owner key, on the consumer's real function.
import { buildOwnerProjectPools, ownerChannelVerdict } from "../../../script/m14/owner-channel"
const recs:any[] = [
  { file:"/p/a.go", name:"serverOptions", kind:"class", line:32, endLine:60, superTypes:[] },
  { file:"/p/a.go", name:"TrustedProxiesRaw", kind:"property", line:60, endLine:60, ownerName:"serverOptions", superTypes:[] },
]
const pools=buildOwnerProjectPools(recs)
const at={type:"uses",srcFile:"/p/a.go",line:40}
const cases: [string,string,any][] = [
  ["C1 owner PRESENT and declares the member", "TrustedProxiesRaw", {owner:"serverOptions"}],
  ["C2 owner ABSENT from the project",         "TrustedProxiesRaw", {owner:"noSuchStruct"}],
  ["C3 owner PRESENT, member names nothing",   "noSuchField",      {owner:"serverOptions"}],
  ["C4 owner present, target is wrong kind",   "serverOptions",    {owner:"serverOptions"}],
  ["C5 no owner at all (row not fed)",         "TrustedProxiesRaw", {}],
]
for (const [label,target,extra] of cases) {
  const v = extra.owner ? ownerChannelVerdict(pools,{...at,target,owner:extra.owner}) : {outcome:"not-applicable(no owner)"}
  console.log(`${label.padEnd(44)} -> ${JSON.stringify(v)}`)
}

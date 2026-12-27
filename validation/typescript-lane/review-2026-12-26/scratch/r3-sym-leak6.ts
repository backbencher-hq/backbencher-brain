import { run } from "./probe"
for (const [n, s] of [
  ["staticBlockLocal", `class A { static { const local = 1; helper() } }\nfunction helper(){}`],
  ["staticBlockVar", `class A { static { let x = 1 } }`],
  ["topBlockLet", `if (cond) { const local = 1 }`],
  ["topForOf", `for (const x of items) { const y = 1 }`],
  ["topTry", `try { const local = 1 } catch (e) { const other = 2 }`],
  ["topWhile", `while (cond) { const local = 1 }`],
  ["topSwitch", `switch (x) { case 1: { const local = 1 } }`],
  ["classFieldCbLocal", `class A { handler = () => { const local = 1 } }`],
  ["classFieldFnLocal", `class A { handler = function() { const local = 1 } }`],
] as Array<[string,string]>) {
  const { res } = await run(s)
  console.log("=== " + n, "SYMS:", res.symbols.map((x:any)=>`${x.kind}:${x.name}`).join(", ") || "(none)")
}

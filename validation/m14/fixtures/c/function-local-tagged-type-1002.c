/* A TAGGED FUNCTION-LOCAL TYPE IS QUALIFIED BY ITS FUNCTION — the three aggregate kinds alike.
 *
 * C keeps a block-scope TAG invisible outside its block (6.2.1p4), which is why three functions in
 * one file may each declare a DIFFERENT `enum ops` and all three be correct:
 *
 *   sqlite/ext/wasm/libcmpp.c:11691  enum ops { op_none, op_set, op_push, op_pop, op_heredoc };
 *   sqlite/ext/wasm/libcmpp.c:11937  enum ops { op_set, op_push, op_pop };
 *   sqlite/ext/wasm/libcmpp.c:12082  enum ops { op_none, op_set, op_push, op_pop };
 *
 * Before this fix that file published 12 `contains` edges under the ONE owner `ops`, so a consumer
 * reading `ops` got the members of three unrelated types. The struct path has qualified a tagged
 * local type since #961 (`lpRandomEntries.pick`); the enum path was gated on the ANONYMOUS
 * placeholder, and the union path on the same placeholder — so the tag was the collision and nothing
 * qualified it.
 */
void alpha(void)
{
  enum ops { OP_NONE, OP_SET };          /* THE DEFECT: owner used to be the bare `ops` */
  enum ops o = OP_SET;
  (void)o;
}

void beta(void)
{
  enum ops { OP_SET, OP_PUSH };          /* a DIFFERENT type with the SAME tag, legal C */
  enum ops o = OP_PUSH;
  (void)o;
}

void gamma(void)
{
  union val { int i; float f; };         /* THE DEFECT, union half */
  union val v;
  v.i = 1;
  (void)v;
}

void delta(void)
{
  struct local_s { int x; };             /* CONTROL: #961 already qualified the struct half */
  struct local_s s;
  s.x = 1;
  (void)s;
}

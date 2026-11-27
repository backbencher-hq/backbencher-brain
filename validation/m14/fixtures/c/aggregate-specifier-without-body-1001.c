/* A SPECIFIER WITHOUT A BODY DECLARES NOTHING.
 *
 * C says a type is DECLARED where its members are written (6.7.2.1 for a struct/union, 6.7.2.2 for
 * an enum). `struct S;`, `union U;` and `enum E;` are forward declarations: they introduce the tag
 * and declare no members. A tag USED in a declaration (`union U u;`) is a REFERENCE to a type, not a
 * second declaration of it.
 *
 * The struct path has refused to publish a bodyless specifier since CGD20. The union and enum paths
 * did not, so every use of a union or enum tag minted a PHANTOM declaration beside the real one —
 * measured at HEAD 505c47f3c as 5 unions + 4 enums in jq's 77 files, 2 + 3 in redis's 250, 1 + 21 in
 * sqlite's 250, 0 in zig — and the phantom carried `memorySize: 0, alignment: 1`, a layout nobody
 * computed. Each phantom is also a false second DECLARATION in the resolution key space: a tag used
 * in five files read as six declarations.
 */
struct SFwd;
union UFwd;
enum EFwd;

struct SDef { int a; };
union UDef { int a; float b; };
enum EDef { Q_ONE, Q_TWO };

struct SFwd *gp;

void use_all(void)
{
  struct SDef sv;        /* CONTROL: the struct path was already right */
  union UDef uv;         /* THE DEFECT: used to mint a second `type UDef` here */
  enum EDef ev;          /* THE DEFECT: used to mint a second `enum EDef` here */
  struct SDef *sp = &sv;
  gp = &sv;
  (void)uv;
  (void)ev;
  (void)sp;
}

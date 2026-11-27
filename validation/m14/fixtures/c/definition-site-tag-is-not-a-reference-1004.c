// fixture: c/definition-site-tag-is-not-a-reference-1004
//
// A DEFINITION'S OWN TAG IS A DECLARATION, NOT A REFERENCE TO ITSELF.
//
//   `struct Tag { ... }` INTRODUCES the tag. The lane publishes the symbol and the members
//   (`contains`); the definition line is not a use site and must not carry `references`.
//   A tagged specifier WITHOUT a body is a use site and keeps its edge — the forward
//   declaration at 25 and the pointer use at 35.
//   `typedef struct { ... } Alias;` KEEPS `references global -> Alias @32`: the alias name is a
//   type expression at its own declaration (pinned by c/layout-widths-from-ast-936 and by
//   the control in c/type-reference-outside-file-1003), so this fixture pins that the ruling
//   did NOT widen to alias names.
//   `typedef int FnType(struct Other *);` does NOT: `FnType` is the entity the typedef creates,
//   and the grammar makes it a `type_identifier` under a `function_declarator`.
//
// Measured before the fix, over 60 `.c` files per corpus: sqlite 125 self-references at
// definition lines (41 of them on typedef lines), jq 51, redis 18 — every one a declaration
// published as a use. The genuine self-use at 21 is the CONTROL: a member says `struct Tag *`
// INSIDE the body, which is a reference to the incomplete type and stays.

struct Tag {
  struct Tag *next; // 21: genuine self-use, keeps `references global -> Tag @21`
  int v;
};

struct Forward; // 25: forward declaration, no body -> a use of the tag
struct Other { // 26: a definition -> no reference at this line
  int a;
};

typedef struct {
  int a;
} Alias; // 32: the alias name keeps `references global -> Alias`
typedef int FnType(struct Other *); // 33: FnType is created here, not used

int use_them(struct Forward *f, struct Other *o, Alias a, FnType *fn); // 35

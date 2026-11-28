// task-22 citation fixture — the ISO C++ vocabulary emission, both directions. Parse-only: the unlisted
// and mis-qualified calls below need not compile; what is asserted is the CLAIM the analyzer emits.
#include <utility>

namespace mylib { int move(int v); }

int target(int x) {
    int a = std::move(x);            // LISTED, root std -> claim languageNamespace ["move"]
    std::string s = std::string("x");   // LISTED, root std -> claim ["string"] (an EXPRESSION, so it is a calls row)
    int b = std::max(a, x);          // LISTED, root std -> claim ["max"]
    int unlisted = std::for_each(nullptr, nullptr, 0);  // root std, symbol UNLISTED -> NO claim
    int project = mylib::move(a);    // listed symbol but root mylib -> NO claim
    int bare = move(x);              // unqualified -> NO claim
    return b + unlisted + project + bare;
}

// THE ISO C LIBRARY ARM (deep review F3). C++ calls the C library UNQUALIFIED (`memcpy`, `strlen`), and
// the std-rooted claim above cannot reach such a spelling by construction. Appended BELOW the pinned
// block above so the line numbers the expectation file pins stay where they are.
namespace mylib { void *free(void *p); }   // a QUALIFIED spelling of a LISTED ISO C name

int iso_c_arm(char *buf, int x) {
    void *p = memcpy(buf, &x, sizeof x);   // LISTED (iso-c-stdlib), UNQUALIFIED -> claim ["memcpy"]
    int n = strlen(buf);                    // LISTED, UNQUALIFIED -> claim ["strlen"]
    void *q = mylib::free(p);               // LISTED name, QUALIFIED root -> NO claim
    int helper = custom_helper(n);           // UNQUALIFIED and UNLISTED -> NO claim
    return helper + (q != nullptr);
}

/* XL-5 POSITIVE CONTROL: the include-chain mechanism.
 *
 * This mirrors the real shape measured on aspnetcore, where 904 of 905 evidenced
 * cross-language edges are `include-chain` and look exactly like this: a `.cpp` calls a
 * symbol declared in a `.h` two include hops away. An arm that resolves only DIRECT
 * includes, or only same-language edges, finds nothing here.
 *
 * The chain: main.c -> a.h -> deep/c.hpp. The declaration of `helper_two` lives only in
 * the C++ header, so the single candidate is reached only transitively.
 */
#include "a.h"

int main(void) {
    return helper_two();
}

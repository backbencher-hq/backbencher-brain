// The C++ end of the chain, two hops from main.c. This is the ONLY declaration of
// `helper_two` in the fixture, so resolving main.c's call to it requires the chain.
#pragma once

int helper_two();

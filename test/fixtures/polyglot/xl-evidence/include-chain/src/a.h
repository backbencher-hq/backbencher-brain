/* Hop 1: a C header included by main.c. It chains on to the C++ header and does NOT
 * declare `helper_two` itself, so the call has exactly one candidate. */
#pragma once
#include "deep/c.hpp"

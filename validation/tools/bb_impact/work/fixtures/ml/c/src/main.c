#include "calc.h"

int calc_sum(int a, int b) { return a + b; }
int render_c(int a) { return calc_sum(a, 1); }
int audit_c(int a) { return calc_sum(a, 2); }

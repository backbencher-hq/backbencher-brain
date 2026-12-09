#include <iostream>
struct Calc { int add(int a, int b) { return a+b; } };
static int deadFunction() { return 0; }
static int usedHelper() { return 1; }
int main() { Calc c; std::cout << c.add(1,2) << usedHelper(); return 0; }

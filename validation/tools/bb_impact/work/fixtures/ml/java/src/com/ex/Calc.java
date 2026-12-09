package com.ex;

public class Calc {
    public int calcSum(int a, int b) { return a + b; }
    public int render(int a) { return calcSum(a, 1); }
    public int audit(int a) { return calcSum(a, 2); }
}

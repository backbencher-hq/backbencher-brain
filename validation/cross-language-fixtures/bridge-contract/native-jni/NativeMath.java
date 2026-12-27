package com.example.orders;

public class NativeMath {
    static {
        System.loadLibrary("orders");
    }

    public static native int addNumbers(int a, int b);
}

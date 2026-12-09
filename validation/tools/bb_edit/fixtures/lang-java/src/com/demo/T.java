package com.demo;

public class T {
  public static int computeTarget(int x) {
    return x + 1;
  }

  public static int computeCaller() {
    return computeTarget(41);
  }
}

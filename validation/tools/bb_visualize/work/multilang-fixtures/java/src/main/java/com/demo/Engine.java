package com.demo;
public class Engine {
    private String name;
    public Engine(String name) { this.name = name; }
    public int run() { return step(); }
    private int step() { return 1; }
}

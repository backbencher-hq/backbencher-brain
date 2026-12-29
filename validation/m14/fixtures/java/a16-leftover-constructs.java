package com.acme.w3;

import java.util.function.BiFunction;
import java.util.function.Supplier;

/**
 * A-016 leftovers — constructs the round-1 survey found with ZERO fixture coverage:
 * `this::` / `super::` / unbound method refs, `synchronized` blocks, `finally`, `yield`
 * switch expressions and text blocks. Wave-3 probe (`.tmp-java-w3/A16.java`) showed the
 * analyzer emits these correctly: the method-reference operands are `calls` targets with
 * confidence 0.8 and no `uses` bare-read fabrication (JAVA-W3-C-001); `synchronized` work()
 * carries the implicit-this owner Child/this; `finally` and `yield` bodies do not disturb
 * the enclosing method; the text block is a plain String return.
 */
public class A16Leftover {
    private final Object lock = new Object();

    static class Base {
        void baseWork() {
        }
    }

    static class Child extends Base {
        int field = 1;

        void work() {
        }

        void childWork() {
        }

        void refs() {
            Runnable r1 = this::childWork;
            Runnable r2 = super::baseWork;
            Supplier<Child> s1 = Child::new;
            Runnable r3 = Child::staticWork;
            Supplier<Integer> s2 = this.field::hashCode;
        }

        static void staticWork() {
        }

        void syncCase() {
            synchronized (lock) {
                work();
            }
        }

        int finallyCase(int x) {
            try {
                return x;
            } finally {
                System.out.println("done");
            }
        }

        int yieldCase(int k) {
            return switch (k) {
                case 1 -> {
                    yield 10;
                }
                case 2 -> {
                    yield 20;
                }
                default -> {
                    yield 0;
                }
            };
        }

        String textBlock() {
            return """
                hello
                world
                """;
        }
    }
}

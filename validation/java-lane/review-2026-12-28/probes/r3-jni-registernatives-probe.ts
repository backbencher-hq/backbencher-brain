/**
 * r3-jni-registernatives-probe.ts — JAVA-W3-X-001.
 * A Java `native` method bound at runtime through a C `JNINativeMethod` /
 * `RegisterNatives` table (no `Java_…` export) must still pair with the C
 * table entry. Compare with a static-link JNI `Java_…` export for the control.
 */
import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
const { pairBridgeFacts } = await import(join(ROOT, "src/ast/bridge-contract.ts"))

async function facts(path: string, content: string) {
  const parsed: any = await ASTEngine.parseTree(path, content)
  return extractBridgeFacts({ language: parsed.language, filePath: path, content, tree: parsed.tree.rootNode })
}

const javaSrc = `package com.example.orders;

public class NativeMath {
    public static native int addNumbers(int a, int b);
    public static native int nativeFoo(int x);
}
`
// Realistic runtime-registration shape: JNI_OnLoad finds the Java class by its
// internal name and registers the table on it. The ABI key is recovered from the
// FindClass literal (class) + the table's bare method name.
const cRegister = `#include <jni.h>
JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM *vm, void *reserved) {
  JNIEnv *env;
  jclass c = (*env)->FindClass(env, "com/example/orders/NativeMath");
  static JNINativeMethod methods[] = {
    {"nativeFoo", "(I)V", (void*)&foo},
  };
  (*env)->RegisterNatives(env, c, methods, 1);
  return JNI_VERSION_1_6;
}
static void foo(JNIEnv *e, jobject o) {}
`
// Control: a huge table with NO class context in the file must not pair (bare key).
const cNoClass = `#include <jni.h>
static JNINativeMethod methods[] = { {"nativeFoo", "(I)V", (void*)&foo} };
void reg(JNIEnv *e, jclass c) { (*e)->RegisterNatives(e, c, methods, 1); }
static void foo(JNIEnv *e, jobject o) {}
`
const cStatic = `#include <jni.h>
JNIEXPORT jint JNICALL Java_com_example_orders_NativeMath_addNumbers(JNIEnv *env, jclass c, jint a, jint b) {
    return a + b;
}
`

const javaFacts = await facts("src/com/example/orders/NativeMath.java", javaSrc)
const regFacts = await facts("native/register.c", cRegister)
const staticFacts = await facts("native/static.c", cStatic)
const noClassFacts = await facts("native/noclass.c", cNoClass)
console.log("java facts:", JSON.stringify(javaFacts.filter((f: any) => f.mechanism === "ffi").map((f: any) => ({ m: f.mechanism, k: f.contractKey, f: f.from?.name }))))
console.log("register.c facts:", JSON.stringify(regFacts.map((f: any) => ({ m: f.mechanism, k: f.contractKey, f: f.from?.name, t: f.to?.name }))))
console.log("static.c facts:", JSON.stringify(staticFacts.filter((f: any) => f.mechanism === "ffi").map((f: any) => ({ k: f.contractKey, f: f.from?.name }))))
console.log("noclass.c facts:", JSON.stringify(noClassFacts.map((f: any) => ({ m: f.mechanism, k: f.contractKey, w: String(f.witness ?? "").slice(-50) }))))
const all = [
  ...javaFacts.map((f: any, i: number) => ({ id: `j${i}`, fact: f, language: "java" })),
  ...regFacts.map((f: any, i: number) => ({ id: `r${i}`, fact: f, language: "c" })),
  ...staticFacts.map((f: any, i: number) => ({ id: `s${i}`, fact: f, language: "c" })),
]
const links = pairBridgeFacts(all)
console.log("links:", JSON.stringify(links))
console.log("RegisterNatives table entry nativeFoo paired with Java nativeFoo:", links.some((l: any) => (l.mechanism === "ffi" || l.mechanism === "abi-link") && /nativeFoo/.test(l.contractKey ?? "")))
console.log("static JNI addNumbers paired (control):", links.some((l: any) => (l.mechanism === "ffi" || l.mechanism === "abi-link") && /addNumbers/.test(l.contractKey ?? "")))

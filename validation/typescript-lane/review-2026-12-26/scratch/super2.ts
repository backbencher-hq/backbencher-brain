class Base {
  value = 1
  dispose(): void {}
}
class Child extends Base {
  value = 2
  dispose(): void {
    super.dispose()
    const v = super.value
    console.log(v)
  }
}

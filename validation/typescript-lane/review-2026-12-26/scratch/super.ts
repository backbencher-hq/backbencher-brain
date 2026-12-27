class Base {
  dispose(): void {}
  run(): void {}
}
class Child extends Base {
  dispose(): void {
    super.dispose()
    this.run()
  }
}
const c = new Child()
c.dispose()
c.run()

class Base {
  queueTask() { return 1 }
}
class Derived extends Base {
  run() { return this.queueTask() }
}
export { Derived, Base }

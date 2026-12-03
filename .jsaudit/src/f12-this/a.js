function helper() { return 0 }
class Widget {
  render() { return this.paint() }
  paint()  { return 1 }
}
export { Widget, helper }

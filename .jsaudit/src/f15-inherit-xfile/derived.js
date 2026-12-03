import { Base } from "./base.js"
export class Derived extends Base {
  run() { return this.queueTask() }
}

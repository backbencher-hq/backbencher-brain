const state = { a: 1 }
class Store { constructor() { this.state = 2 } }
function run() { const store = new Store(); return state }

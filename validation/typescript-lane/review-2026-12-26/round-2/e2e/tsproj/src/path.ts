export function basename(p: string): string { return p }
export class C { private x = 1; m() { return this.x } }
class Base { dispose(): void {} }
class Child extends Base { dispose(): void { super.dispose() } }

import Link from "next/link"

export function AtlasNav() {
  return (
    <header className="nav container">
      <Link className="brand" href="/">
        <b>bb</b>
        <span>backbencher</span>
      </Link>
      <ul>
        <li><Link href="#register">The register</Link></li>
        <li><Link href="#evidence">Evidence</Link></li>
        <li><Link href="/docs">Docs</Link></li>
        <li><Link href="/tools">Tools</Link></li>
        <li><Link href="/editors">Editors</Link></li>
      </ul>
      <Link className="install" href="/install">Install bb →</Link>
    </header>
  )
}

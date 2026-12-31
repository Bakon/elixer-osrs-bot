// Every launcher build is a new minor version (2.4.0, 2.5.0, ...): script
// updates after it count up the patch in runtime/VERSION (see
// tools/bump-scripts-version.mjs). Runs as part of beforeBuildCommand, and puts
// the new version in runtime/VERSION too, the one number the launcher shows.
import { readFileSync, writeFileSync } from "node:fs"

const path = new URL("../package.json", import.meta.url)
const raw = readFileSync(path, "utf8")
const pkg = JSON.parse(raw)

const [maj, min] = pkg.version.split(".").map(Number)
pkg.version = `${maj}.${min + 1}.0`

// Preserve the file's tab-indent + CRLF style.
writeFileSync(path, JSON.stringify(pkg, null, "\t").replace(/\n/g, "\r\n") + "\r\n")
writeFileSync(new URL("../../runtime/VERSION", import.meta.url), pkg.version + "\n")
console.log("elixer-launcher version ->", pkg.version)

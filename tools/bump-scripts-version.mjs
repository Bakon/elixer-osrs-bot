// A script update: counts up the patch in runtime/VERSION (2.4.0 -> 2.4.1).
// Commit it with the update, push, then release it as v<version> with the zip
// and the launcher exe of that line (see package-release.sh).
import { readFileSync, writeFileSync } from "node:fs"

const path = new URL("../runtime/VERSION", import.meta.url)
const [maj, min, pat] = readFileSync(path, "utf8").trim().split(".").map(Number)
const version = `${maj}.${min}.${pat + 1}`
writeFileSync(path, version + "\n")
console.log("scripts version ->", version)

// Development only: the browser preview reads this PC's real data, read-only,
// so what the preview changes stays in the page:
// - the app's data folder: stats, favorites, recents;
// - the repo's runtime: the scripts (as the launcher lists them) and the
//   shared catalog.
import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const DATA_DIR = join(process.env.APPDATA ?? "", "com.elixer.scripts")
const DATA_FILES = ["stats.json", "library.json"]
const RUNTIME = fileURLToPath(new URL("../runtime/", import.meta.url))
// The launcher's own clean-up after a stop, not a script to run.
const RELEASE_CLIENT_SCRIPT = "release-client.simba"

function quoted(content, key) {
	for (const line of content.split(/\r?\n/)) {
		if (!line.includes(key)) continue
		const match = line.match(/'([^']*)'/)
		if (match) return match[1]
	}
}

function titleize(part) {
	return part
		.split(/[-_]/)
		.filter(Boolean)
		.map((w) => w[0].toUpperCase() + w.slice(1))
		.join(" ")
}

// The same list the launcher's list_local_scripts makes.
async function collect(dir, out) {
	for (const entry of await readdir(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name)
		if (entry.isDirectory()) {
			if (!entry.name.startsWith("_") && !entry.name.startsWith(".")) await collect(path, out)
			continue
		}
		if (!entry.name.endsWith(".simba") || entry.name === RELEASE_CLIENT_SCRIPT) continue
		const stem = entry.name.slice(0, -".simba".length)
		const content = await readFile(path, "utf8")
		const revision = Number(quoted(content, "SCRIPT_REVISION")) || 1
		const by = stem.lastIndexOf("-by-")
		out.push({
			id: quoted(content, "SCRIPT_ID") || stem,
			url: path.slice(join(RUNTIME, "Scripts").length + 1).replaceAll("\\", "/"),
			title: titleize(by === -1 ? stem : stem.slice(0, by)),
			description: `Local script — revision ${revision}.`,
			content: "",
			published: true,
			protected: { username: "local", avatar: "", revision, updated_at: 0 },
			metadata: { status: "official", kind: "free", stage: "stable" },
			access: true
		})
	}
	return out
}

async function answer(name) {
	if (DATA_FILES.includes(name)) return readFile(join(DATA_DIR, name))
	if (name === "script-library.json") return readFile(join(RUNTIME, "script-library.json"))
	if (name === "scripts") {
		const list = await collect(join(RUNTIME, "Scripts"), [])
		list.sort((a, b) => a.title.toLowerCase().localeCompare(b.title.toLowerCase()))
		return JSON.stringify(list)
	}
}

/** @type {import("vite").Plugin} */
export const realData = {
	name: "real-data",
	apply: "serve",
	configureServer(server) {
		server.middlewares.use("/__data", async (req, res, next) => {
			const name = (req.url ?? "").replace(/^\//, "")
			try {
				const body = await answer(name)
				if (body === undefined) return next()
				res.setHeader("Content-Type", "application/json")
				res.end(body)
			} catch {
				res.statusCode = 404
				res.end()
			}
		})
	}
}

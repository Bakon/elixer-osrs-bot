// Development only: the browser preview reads this PC's real launcher data
// (stats, favorites, recents) from the app's data folder. Read-only: what the
// preview changes stays in the page.
import { readFile } from "node:fs/promises"
import { join } from "node:path"

const DATA_DIR = join(process.env.APPDATA ?? "", "com.elixer.scripts")
const FILES = ["stats.json", "library.json"]

/** @type {import("vite").Plugin} */
export const realData = {
	name: "real-data",
	apply: "serve",
	configureServer(server) {
		server.middlewares.use("/__data", async (req, res, next) => {
			const name = (req.url ?? "").replace(/^\//, "")
			if (!FILES.includes(name)) return next()
			try {
				const text = await readFile(join(DATA_DIR, name))
				res.setHeader("Content-Type", "application/json")
				res.end(text)
			} catch {
				res.statusCode = 404
				res.end()
			}
		})
	}
}

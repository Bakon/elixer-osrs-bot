// osrs-bot: what updates brought this install, kept per install (updates.json
// via the Tauri store) so the Updates page can list it without a connection:
// the script changes put in place, and each launcher version it moved to.
// Also whether updates happen by themselves.
import { getVersion } from "@tauri-apps/api/app"
import { load as storeLoad, type Store as TauriStore } from "@tauri-apps/plugin-store"
import { Store } from "./store"

export interface UpdateEntry {
	at: number
	kind: "scripts" | "launcher" | "pin"
	version?: string // the launcher version it moved to, or the release the scripts were set to
	notes: string[] // first lines of the commits behind a script update
}

const MAX_ENTRIES = 200

class Updates extends Store {
	log: UpdateEntry[] = [] // newest first
	seen = 0 // when the Updates page was last looked at
	auto = true // check in the background and put new scripts in place
	#store: TauriStore | null = null

	async init() {
		if (this.#store) return
		this.#store = await storeLoad("updates.json", { autoSave: true, defaults: { log: [], seen: 0, auto: true } })
		this.log = ((await this.#store.get("log")) as UpdateEntry[]) ?? []
		this.seen = ((await this.#store.get("seen")) as number) ?? 0
		this.auto = ((await this.#store.get("auto")) as boolean) ?? true

		// A launcher version this install hasn't run before means it was updated.
		const version = await getVersion().catch(() => "")
		const last = (await this.#store.get("launcher")) as string | undefined
		if (version && last && last !== version) this.#add({ at: Date.now(), kind: "launcher", version, notes: [] })
		if (version && last !== version) void this.#store.set("launcher", version)
		this.emit()
	}

	get unseen() {
		return this.log.some((e) => e.at > this.seen)
	}

	scriptsUpdated(notes: string[]) {
		this.#add({ at: Date.now(), kind: "scripts", notes })
	}

	// The scripts were set to a release's (null: back to the latest).
	scriptsSet(tag: string | null) {
		this.#add({ at: Date.now(), kind: "pin", version: tag ?? undefined, notes: [] })
	}

	markSeen() {
		if (!this.unseen) return
		this.seen = Date.now()
		void this.#store?.set("seen", this.seen)
		this.emit()
	}

	setAuto(on: boolean) {
		this.auto = on
		void this.#store?.set("auto", on)
		this.emit()
	}

	#add(entry: UpdateEntry) {
		this.log = [entry, ...this.log].slice(0, MAX_ENTRIES)
		void this.#store?.set("log", this.log)
		this.emit()
	}
}

export const updates = new Updates()

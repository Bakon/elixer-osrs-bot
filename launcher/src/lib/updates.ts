// osrs-bot: what updates brought this install, kept per install (updates.json
// via the Tauri store) so the Updates page can list it without a connection:
// the script changes put in place, and each launcher version it moved to.
// Also whether updates happen by themselves, what the last check found, and
// the update a click runs.
import { getVersion } from "@tauri-apps/api/app"
import { invoke } from "@tauri-apps/api/core"
import { load as storeLoad, type Store as TauriStore } from "@tauri-apps/plugin-store"
import type { Announcement } from "./library"
import { Store } from "./store"
import { toasts } from "./toasts"

export interface UpdateEntry {
	at: number
	kind: "scripts" | "launcher" | "pin"
	version?: string // the version it moved to, or the release it was set to
	notes: string[] // first lines of the commits behind a script update
}

export interface UpdateInfo {
	scripts: number // runtime files that differ from where updates go
	notes: string[] // first lines of the commits behind them
	launcher: string | null // tag of a newer launcher release
}

export interface UpdateReport {
	checked: boolean
	busy: boolean
	updated: number
	removed: number
	error: string | null
	pinned: string | null // the release the scripts are held at
}

// One number for launcher and scripts: a launcher is a minor version (v2.4),
// the script updates after it count up the patch (v2.4.1, v2.4.2, ...).
export function versionLabel(version: string) {
	const v = version.replace(/^v/, "")
	return "v" + (/^\d+\.\d+\.0$/.test(v) ? v.slice(0, -2) : v)
}

const MAX_ENTRIES = 200
const NOTE_MS = 8000
const JUST_UPDATED_MS = 5_000
const ANNOUNCE_MS = 5_000

class Updates extends Store {
	log: UpdateEntry[] = [] // newest first
	seen = 0 // when the Updates page was last looked at
	auto = true // check in the background and put new scripts in place
	info: UpdateInfo | null = null // what the last check found
	busy = false // a clicked update is running
	applying = false // new scripts are being put in place in the background
	justUpdated: "" | "scripts" | "launcher" = "" // what was updated a moment ago
	note = "" // how the last clicked update went, for a moment
	noteTone: "ok" | "error" | "" = ""
	runtimeVersion = "" // of the scripts and libraries (runtime/VERSION)
	announced: string[] = [] // the announcements already shown
	#newInstall = false
	#store: TauriStore | null = null

	async init() {
		if (this.#store) return
		this.#store = await storeLoad("updates.json", { autoSave: true, defaults: { log: [], seen: 0, auto: true } })
		this.log = ((await this.#store.get("log")) as UpdateEntry[]) ?? []
		this.seen = ((await this.#store.get("seen")) as number) ?? 0
		this.auto = ((await this.#store.get("auto")) as boolean) ?? true
		this.announced = ((await this.#store.get("announced")) as string[]) ?? []

		// A launcher version this install hasn't run before means it was updated.
		// A version picked on the Updates page also explains a launcher change.
		await this.readVersion()
		const picked = await this.syncPin()
		const version = await getVersion().catch(() => "")
		const last = (await this.#store.get("launcher")) as string | undefined
		this.#newInstall = !last
		if (version && last && last !== version && !picked)
			this.#add({ at: Date.now(), kind: "launcher", version, notes: [] })
		if (version && last && last !== version) this.#flashUpdated("launcher")
		if (version && last !== version) void this.#store.set("launcher", version)
		this.emit()
	}

	// News that comes with the scripts, each shown once as a toast. A new
	// install takes what's there already as seen.
	announce(list: Announcement[]) {
		if (!this.#store) return
		const quiet = this.#newInstall
		this.#newInstall = false
		const fresh = list.filter((a) => !this.announced.includes(a.id))
		if (fresh.length === 0) return
		this.announced = [...this.announced, ...fresh.map((a) => a.id)]
		void this.#store.set("announced", this.announced)
		if (!quiet) for (const a of fresh) toasts.info(a.title, a.text, ANNOUNCE_MS)
	}

	get unseen() {
		return this.log.some((e) => e.at > this.seen)
	}

	async readVersion() {
		const status = await invoke<{ version?: string }>("update_status").catch(() => null)
		this.runtimeVersion = status?.version ?? ""
		this.emit()
		return this.runtimeVersion
	}

	async scriptsUpdated(notes: string[]) {
		const version = (await this.readVersion()) || undefined
		this.#add({ at: Date.now(), kind: "scripts", version, notes })
		this.#flashUpdated("scripts")
	}

	#flashUpdated(what: "scripts" | "launcher") {
		this.justUpdated = what
		setTimeout(() => {
			this.justUpdated = ""
			this.emit()
		}, JUST_UPDATED_MS)
	}

	setApplying(on: boolean) {
		this.applying = on
		this.emit()
	}

	// Logs a change of the release this install is held at; true when it did.
	async syncPin() {
		const status = await invoke<{ author: boolean; pinned: string | null }>("update_status").catch(() => null)
		if (!status || status.author || !this.#store) return false
		const before = (await this.#store.get("pinned")) as string | null | undefined
		const now = status.pinned ?? null
		if (before === now) return false
		void this.#store.set("pinned", now)
		if (before === undefined) return false
		this.#add({ at: Date.now(), kind: "pin", version: now ?? undefined, notes: [] })
		return true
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

	setInfo(info: UpdateInfo | null) {
		this.info = info
		this.emit()
	}

	// A click: checks, puts new scripts in place and, with a newer launcher,
	// swaps it in and restarts.
	async run() {
		if (this.busy) return
		this.busy = true
		this.note = ""
		this.emit()
		try {
			// What changed, for the log (no earlier check with automatic updates off).
			const found = this.info ?? (await invoke<UpdateInfo>("check_update").catch(() => null))
			const report = await invoke<UpdateReport>("run_update")
			const changed = report.updated + report.removed
			if (report.error) console.error("update:", report.error)
			if (!report.checked) {
				this.#show("Development copy: use git pull", "error")
			} else if (changed > 0) {
				this.scriptsUpdated(found?.notes ?? [])
				// Reload so the script list picks up new and changed scripts.
				this.#show(`Updated ${changed} file${changed === 1 ? "" : "s"}`, "ok")
				setTimeout(() => location.reload(), 1500)
			} else if (report.error) {
				this.#show("Update failed (offline?)", "error")
			} else {
				this.info = null
				this.#show("Up to date", "ok")
			}
		} catch (e) {
			this.#show(String(e), "error")
		} finally {
			this.busy = false
			this.emit()
		}
	}

	#show(text: string, tone: "ok" | "error") {
		this.note = text
		this.noteTone = tone
		this.emit()
		setTimeout(() => {
			if (this.note !== text) return
			this.note = ""
			this.noteTone = ""
			this.emit()
		}, NOTE_MS)
	}

	#add(entry: UpdateEntry) {
		this.log = [entry, ...this.log].slice(0, MAX_ENTRIES)
		void this.#store?.set("log", this.log)
		this.emit()
	}
}

export const updates = new Updates()

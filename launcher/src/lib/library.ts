// osrs-bot: script library state, in two layers.
//
// Shared (runtime/script-library.json, ships with the repo and the release
// zip): display names, skills, descriptions, images, works/partly broken/broken
// verdicts with a note on what doesn't work, the scripts disabled for other
// users, the beta scripts and news about new and fixed scripts (each shown
// once per install, as a toast). Every install shows the same catalog;
// only the author's install (the runtime inside the git checkout) can edit it.
//
// Personal (library.json via the Tauri store, per install): favorites,
// recently ran, hidden scripts, the last opened script and whether beta
// scripts show.
import { invoke } from "@tauri-apps/api/core"
import { load as storeLoad, type Store as TauriStore } from "@tauri-apps/plugin-store"
import { Store } from "./store"

export type ScriptVerdict = "works" | "partial" | "broken"

export interface ScriptOverride {
	title?: string
	description?: string // markdown
	image?: string // data URL
	category?: string // category key from categories.ts
	also?: string[] // more skills it shows under (category keys)
}

export interface Announcement {
	id: string
	title: string
	text: string
}

interface ScriptLibraryFile {
	author: boolean
	content: string
}

function sortedRecord<T>(record: Record<string, T>): Record<string, T> {
	return Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)))
}

class Library extends Store {
	// personal
	favorites: string[] = []
	// Until a favorite is moved by hand, favorites follow the All list's order.
	favoritesManual = false
	recents: Record<string, number> = {}
	hidden: string[] = []
	lastViewed = ""
	showBeta = false
	// shared
	verdicts: Record<string, ScriptVerdict> = {}
	verdictNotes: Record<string, string> = {} // what doesn't work, for partly broken or broken
	overrides: Record<string, ScriptOverride> = {}
	disabled: string[] = []
	// Beta scripts are in disabled too, so launchers from before beta existed
	// leave them out; this one shows them to whoever turns beta scripts on.
	beta: string[] = []
	announcements: Announcement[] = []
	author = false
	#store: TauriStore | null = null

	async init() {
		if (this.#store) return
		this.#store = await storeLoad("library.json", {
			autoSave: true,
			defaults: { favorites: [], recents: {}, hidden: [] }
		})
		this.favorites = ((await this.#store.get("favorites")) as string[]) ?? []
		this.favoritesManual = ((await this.#store.get("favoritesManual")) as boolean) ?? false
		this.recents = ((await this.#store.get("recents")) as Record<string, number>) ?? {}
		this.hidden = ((await this.#store.get("hidden")) as string[]) ?? []
		this.lastViewed = ((await this.#store.get("lastViewed")) as string) ?? ""
		this.showBeta = ((await this.#store.get("showBeta")) as boolean) ?? false

		await this.loadShared()
	}

	// The shared file comes with the scripts, so a script update can change it.
	async loadShared() {
		const file = await invoke<ScriptLibraryFile>("read_script_library").catch((e) => {
			console.error(e)
			return { author: false, content: "" }
		})
		this.author = file.author
		try {
			const shared = file.content ? JSON.parse(file.content) : {}
			this.verdicts = shared.verdicts ?? {}
			this.verdictNotes = shared.verdictNotes ?? {}
			this.overrides = shared.overrides ?? {}
			this.disabled = shared.disabled ?? []
			this.beta = shared.beta ?? []
			this.announcements = shared.announcements ?? []
		} catch (e) {
			console.error("script-library.json is not valid JSON", e)
		}
		this.emit()
	}

	async #saveShared() {
		if (!this.author) return
		const content = JSON.stringify(
			{
				announcements: this.announcements,
				verdicts: sortedRecord(this.verdicts),
				verdictNotes: sortedRecord(this.verdictNotes),
				disabled: [...this.disabled].sort(),
				beta: [...this.beta].sort(),
				overrides: sortedRecord(this.overrides)
			},
			null,
			"\t"
		)
		await invoke("write_script_library", { content: content + "\n" })
	}

	async setLastViewed(id: string) {
		if (this.lastViewed === id) return
		this.lastViewed = id
		this.emit()
		await this.#store?.set("lastViewed", id)
	}

	isHidden(id: string) {
		return this.hidden.includes(id)
	}

	async toggleHidden(id: string) {
		this.hidden = this.isHidden(id) ? this.hidden.filter((h) => h !== id) : [...this.hidden, id]
		this.emit()
		await this.#store?.set("hidden", this.hidden)
	}

	isDisabled(id: string) {
		return this.disabled.includes(id)
	}

	// Disabled scripts are left out entirely for other users; the author still
	// sees them (marked) so they can be re-enabled.
	isAvailable(id: string) {
		return this.author || !this.isDisabled(id) || (this.showBeta && this.isBeta(id))
	}

	isBeta(id: string) {
		return this.beta.includes(id)
	}

	async setShowBeta(value: boolean) {
		this.showBeta = value
		this.emit()
		await this.#store?.set("showBeta", value)
	}

	async toggleDisabled(id: string) {
		if (!this.author) return
		// Start from the file on disk: it may have changed since it was loaded
		// (a script update, a hand edit), and saving writes the whole file.
		await this.loadShared()
		this.disabled = this.isDisabled(id)
			? this.disabled.filter((d) => d !== id)
			: [...this.disabled, id]
		this.emit()
		await this.#saveShared()
	}

	isFavorite(id: string) {
		return this.favorites.includes(id)
	}

	// `order` is every script id in the All list's order. A new favorite goes in
	// before the first favorite that comes after it there, so it lands in its
	// place in the list.
	async toggleFavorite(id: string, order: string[]) {
		if (this.isFavorite(id)) {
			this.favorites = this.favorites.filter((f) => f !== id)
		} else {
			const pos = (f: string) => (order.includes(f) ? order.indexOf(f) : order.length)
			const at = this.favorites.findIndex((f) => pos(f) > pos(id))
			this.favorites =
				at === -1
					? [...this.favorites, id]
					: [...this.favorites.slice(0, at), id, ...this.favorites.slice(at)]
		}
		this.emit()
		await this.#store?.set("favorites", this.favorites)
	}

	// Position in the hand-made favorites order.
	favoriteRank(id: string) {
		const i = this.favorites.indexOf(id)
		return i === -1 ? Number.MAX_SAFE_INTEGER : i
	}

	// Swaps a favorite with the one shown next to it. The first move starts
	// from the All list's order, which is what the list showed until then.
	async moveFavorite(id: string, otherId: string, order: string[]) {
		const next = [...this.favorites]
		if (!this.favoritesManual) {
			const pos = (f: string) => (order.includes(f) ? order.indexOf(f) : order.length)
			next.sort((a, b) => pos(a) - pos(b))
		}
		const from = next.indexOf(id)
		const to = next.indexOf(otherId)
		if (from === -1 || to === -1) return
		;[next[from], next[to]] = [next[to], next[from]]
		this.favorites = next
		this.favoritesManual = true
		this.emit()
		await this.#store?.set("favorites", this.favorites)
		await this.#store?.set("favoritesManual", true)
	}

	async recordRun(id: string) {
		this.recents = { ...this.recents, [id]: Date.now() }
		this.emit()
		await this.#store?.set("recents", this.recents)
	}

	async setVerdict(id: string, verdict: ScriptVerdict) {
		if (!this.author) return
		// Start from the file on disk: it may have changed since it was loaded
		// (a script update, a hand edit), and saving writes the whole file.
		await this.loadShared()
		const next = { ...this.verdicts }
		if (next[id] === verdict) {
			delete next[id] // clicking the active verdict clears it
		} else {
			next[id] = verdict
		}
		this.verdicts = next
		// A script that works (again) has nothing left to note.
		if (next[id] !== "partial" && next[id] !== "broken" && id in this.verdictNotes) {
			const notes = { ...this.verdictNotes }
			delete notes[id]
			this.verdictNotes = notes
		}
		this.emit()
		await this.#saveShared()
	}

	async setVerdictNote(id: string, note: string) {
		if (!this.author) return
		await this.loadShared()
		const notes = { ...this.verdictNotes }
		if (note.trim()) notes[id] = note.trim()
		else delete notes[id]
		this.verdictNotes = notes
		this.emit()
		await this.#saveShared()
	}

	override(id: string): ScriptOverride {
		return this.overrides[id] ?? {}
	}

	async setOverride(id: string, patch: ScriptOverride) {
		if (!this.author) return
		// Start from the file on disk: it may have changed since it was loaded
		// (a script update, a hand edit), and saving writes the whole file.
		await this.loadShared()
		const merged = { ...this.override(id), ...patch }
		// Drop empty strings so we fall back to the inferred/default values.
		for (const k of Object.keys(merged) as (keyof ScriptOverride)[]) {
			if (!merged[k]) delete merged[k]
		}
		const next = { ...this.overrides, [id]: merged }
		if (Object.keys(merged).length === 0) delete next[id]
		this.overrides = next
		this.emit()
		await this.#saveShared()
	}
}

export const library = new Library()

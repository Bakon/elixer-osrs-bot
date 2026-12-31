// The open game clients and the one picked to run scripts on. Lives outside
// the pages so the pick stays put while browsing scripts.
import { invoke } from "@tauri-apps/api/core"
import { channelManager } from "./channels"
import { names } from "./names"
import { stats } from "./stats"
import { Store } from "./store"

export interface ClientWindow {
	pid: number
	hwnd: number
	name: string
	title: string
}

// "RuneLite 12345": the window title without the character name RuneLite puts
// after it, and the process id, which tells two clients apart.
export function clientLabel(c: ClientWindow) {
	const title = c.title || c.name || "Unknown client"
	const at = title.indexOf(" - ")
	return `${at === -1 ? title : title.slice(0, at)} ${c.pid}`
}

// The label with the character logged in on that client, when names are shown:
// as a script on it read the name, else from the window title.
export function clientDisplay(c: ClientWindow) {
	const label = clientLabel(c)
	if (!names.shown) return label
	let name = ""
	for (const id of channelManager.processes) {
		const e = channelManager.channels[id]
		if ((e?.client as ClientWindow | null)?.pid === c.pid) name = stats.characterOf(id) || name
	}
	const at = c.title.indexOf(" - ")
	if (!name && at !== -1) name = c.title.slice(at + 3)
	return name ? `${label} · ${name}` : label
}

class Clients extends Store {
	list: ClientWindow[] = []
	selected: ClientWindow | null = null
	#loaded = false

	async load() {
		if (this.#loaded) return
		this.#loaded = true
		await this.refresh()
	}

	// Re-reads the open windows. The pick survives as long as its window does.
	async refresh() {
		try {
			this.list = await invoke<ClientWindow[]>("list_clients")
		} catch (e) {
			console.error(e)
		}
		const pid = this.selected?.pid
		this.selected = this.list.find((c) => c.pid === pid) ?? null
		if (pid !== undefined && !this.selected) await invoke("set_client", {}).catch(console.error)
		this.emit()
	}

	async select(client: ClientWindow) {
		this.selected = client
		this.emit()
		await invoke("set_client", { client })
	}
}

export const clients = new Clients()

// The open game clients and the one picked to run scripts on. Lives outside
// the pages so the pick stays put while browsing scripts.
import { invoke } from "@tauri-apps/api/core"
import { Store } from "./store"

export interface ClientWindow {
	pid: number
	hwnd: number
	name: string
	title: string
}

export function clientLabel(c: ClientWindow) {
	return c.title || c.name || "Unknown client"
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

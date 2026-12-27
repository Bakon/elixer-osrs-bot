// Small notices at the bottom right: errors, and what an update brought. Each
// closes itself after a while (not while the mouse is on it), and the same
// notice twice restarts its timer instead of stacking.
import { Store } from "./store"

export type ToastKind = "error" | "info"

export interface Toast {
	id: number
	kind: ToastKind
	title: string
	text: string
	ms: number
}

const SHOW_MS = 10_000
const MAX_TOASTS = 5

class Toasts extends Store {
	items: Toast[] = []
	#next = 1
	#timers = new Map<number, ReturnType<typeof setTimeout>>()
	#held = new Set<number>()

	error(text: string) {
		this.#show("error", "", text, SHOW_MS)
	}

	info(title: string, text = "", ms = SHOW_MS) {
		this.#show("info", title, text, ms)
	}

	dismiss(id: number) {
		clearTimeout(this.#timers.get(id))
		this.#timers.delete(id)
		this.#held.delete(id)
		if (!this.items.some((t) => t.id === id)) return
		this.items = this.items.filter((t) => t.id !== id)
		this.emit()
	}

	hold(id: number) {
		this.#held.add(id)
		clearTimeout(this.#timers.get(id))
		this.#timers.delete(id)
	}

	release(id: number) {
		this.#held.delete(id)
		const toast = this.items.find((t) => t.id === id)
		if (toast) this.#arm(toast)
	}

	#show(kind: ToastKind, title: string, text: string, ms: number) {
		const same = this.items.find((t) => t.kind === kind && t.title === title && t.text === text)
		if (same) {
			this.#arm(same)
			return
		}
		const toast = { id: this.#next++, kind, title, text, ms }
		this.items = [...this.items, toast]
		while (this.items.length > MAX_TOASTS) this.dismiss(this.items[0].id)
		this.#arm(toast)
		this.emit()
	}

	#arm(toast: Toast) {
		clearTimeout(this.#timers.get(toast.id))
		if (this.#held.has(toast.id)) return
		this.#timers.set(
			toast.id,
			setTimeout(() => this.dismiss(toast.id), toast.ms)
		)
	}
}

export const toasts = new Toasts()

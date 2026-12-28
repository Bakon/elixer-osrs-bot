// osrs-bot: playtime per run, kept per install (stats.json via the Tauri store):
// which script and skill ran, for how long, and how much of that time was
// breaks and sleeps. The antiban prints a marker line when a break or sleep
// starts and ends; those lines are read here and kept out of the log.
import { load as storeLoad, type Store as TauriStore } from "@tauri-apps/plugin-store"
import { Store } from "./store"

export interface Session {
	script: string // script id
	title: string // display title when it ran
	skill: string // category key when it ran
	start: number
	end: number
	breakMs: number
	sleepMs: number
}

export const STAT_MARKER = "##elixer-stat "

// Runs shorter than this are a start that failed, not playtime.
const MIN_SESSION_MS = 5_000
// A running session's end is saved this often, so a crash loses at most this.
const HEARTBEAT_MS = 60_000

interface OpenSession {
	session: Session
	pause: "break" | "sleep" | null
	pauseStart: number
}

class Stats extends Store {
	sessions: Session[] = []
	#open = new Map<number, OpenSession>()
	#store: TauriStore | null = null
	#heartbeat: ReturnType<typeof setInterval> | null = null

	async init() {
		if (this.#store) return
		this.#store = await storeLoad("stats.json", { autoSave: true, defaults: { sessions: [] } })
		this.sessions = ((await this.#store.get("sessions")) as Session[]) ?? []
		this.emit()
	}

	isLive(session: Session) {
		for (const open of this.#open.values()) if (open.session === session) return true
		return false
	}

	begin(channel: number, script: string, title: string, skill: string) {
		const now = Date.now()
		const session: Session = { script, title, skill, start: now, end: now, breakMs: 0, sleepMs: 0 }
		this.sessions = [...this.sessions, session]
		this.#open.set(channel, { session, pause: null, pauseStart: 0 })
		this.#heartbeat ??= setInterval(() => this.#tick(), HEARTBEAT_MS)
		this.emit()
	}

	// True when the line was a stats marker, which then isn't a log line.
	mark(channel: number, line: string): boolean {
		const at = line.indexOf(STAT_MARKER)
		if (at === -1) return false
		const open = this.#open.get(channel)
		if (!open) return true

		const [kind, edge] = line.slice(at + STAT_MARKER.length).trim().split("-")
		const now = Date.now()
		this.#closePause(open, now)
		if (edge === "start" && (kind === "break" || kind === "sleep")) {
			open.pause = kind
			open.pauseStart = now
		}
		open.session.end = now
		this.#save()
		return true
	}

	finish(channel: number, at = Date.now()) {
		const open = this.#open.get(channel)
		if (!open) return
		this.#open.delete(channel)
		this.#closePause(open, at)
		open.session.end = Math.max(open.session.start, at)
		if (open.session.end - open.session.start < MIN_SESSION_MS) {
			this.sessions = this.sessions.filter((s) => s !== open.session)
		}
		if (this.#open.size === 0 && this.#heartbeat) {
			clearInterval(this.#heartbeat)
			this.#heartbeat = null
		}
		this.#save()
	}

	#closePause(open: OpenSession, at: number) {
		if (!open.pause) return
		const ms = Math.max(0, at - open.pauseStart)
		if (open.pause === "break") open.session.breakMs += ms
		else open.session.sleepMs += ms
		open.pause = null
	}

	#tick() {
		const now = Date.now()
		for (const open of this.#open.values()) {
			if (open.pause) {
				const kind = open.pause
				this.#closePause(open, now)
				open.pause = kind
				open.pauseStart = now
			}
			open.session.end = now
		}
		this.#save()
	}

	#save() {
		this.sessions = [...this.sessions]
		this.emit()
		void this.#store?.set("sessions", this.sessions)
	}
}

export const stats = new Stats()

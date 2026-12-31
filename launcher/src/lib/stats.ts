// osrs-bot: playtime per run, kept per install (stats.json via the Tauri store):
// which script and skill ran, on which character, for how long, and how much
// of that time was breaks and sleeps. The antiban prints a marker line with the
// character's name (hex, so it's never readable anywhere else) and when a
// break or sleep starts and ends; those lines are read here and kept out of
// the log.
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
	character?: string // name of the logged-in character, once the script has read it
	pauses?: Pause[] // when the breaks and sleeps were (runs before this was kept have none)
	xp?: number // XP gained, as the XP bar counted it (runs before this was kept have none)
}

export interface Pause {
	kind: "break" | "sleep"
	start: number
	end: number
}

export const STAT_MARKER = "##elixer-stat "
const ACCOUNT_MARKER = "account "
const XP_MARKER = "xp "

// Runs shorter than this (a start that failed, a quick test) aren't kept.
const MIN_SESSION_MS = 60_000
// A running session's end is saved this often, so a crash loses at most this.
const HEARTBEAT_MS = 60_000

interface OpenSession {
	session: Session
	pause: "break" | "sleep" | null
	pauseStart: number
	xpStart?: number // the XP bar's count when this run first read it
}

class Stats extends Store {
	sessions: Session[] = []
	// Names merged into one account (a name change): name → the name that
	// account is filed under. Names without an entry are an account of their own.
	accounts: Record<string, string> = {}
	#open = new Map<number, OpenSession>()
	#characters = new Map<number, string>() // channel → the name its script last read
	#store: TauriStore | null = null
	#heartbeat: ReturnType<typeof setInterval> | null = null

	async init() {
		if (this.#store) return
		this.#store = await storeLoad("stats.json", { autoSave: true, defaults: { sessions: [], accounts: {} } })
		const sessions = ((await this.#store.get("sessions")) as Session[]) ?? []
		this.sessions = sessions.filter((s) => s.end - s.start >= MIN_SESSION_MS)
		if (this.sessions.length !== sessions.length) void this.#store.set("sessions", this.sessions)
		this.accounts = ((await this.#store.get("accounts")) as Record<string, string>) ?? {}
		this.emit()
	}

	// The character a channel's script runs on, also after it stopped.
	characterOf(channel: number) {
		return this.#characters.get(channel)
	}

	accountOf(name: string) {
		return this.accounts[name] ?? name
	}

	// Files every name of a's account under b's account.
	merge(a: string, b: string) {
		const from = this.accountOf(a)
		const to = this.accountOf(b)
		if (from === to) return
		const next = { ...this.accounts }
		for (const name of this.#names()) if (this.accountOf(name) === from) next[name] = to
		delete next[to]
		this.#saveAccounts(next)
	}

	// Makes a name its own account again. Returns what the rest of its old
	// account is filed under now.
	split(name: string): string {
		const root = this.accountOf(name)
		const next = { ...this.accounts }
		delete next[name]
		let rest = root
		if (root === name) {
			const others = Object.keys(next).filter((n) => next[n] === name)
			if (others.length) {
				rest = others[0]
				for (const n of others) next[n] = rest
				delete next[rest]
			}
		}
		this.#saveAccounts(next)
		return rest
	}

	#names() {
		return new Set(this.sessions.flatMap((s) => (s.character ? [s.character] : [])))
	}

	#saveAccounts(next: Record<string, string>) {
		this.accounts = next
		this.emit()
		void this.#store?.set("accounts", next)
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

		const body = line.slice(at + STAT_MARKER.length).trim()
		if (body.startsWith(ACCOUNT_MARKER)) {
			const hex = body.slice(ACCOUNT_MARKER.length).trim()
			if (/^(?:[0-9a-f]{2})+$/i.test(hex)) {
				const name = hex.match(/../g)!.map((h) => String.fromCharCode(parseInt(h, 16))).join("")
				this.#character(channel, open, name)
			}
			return true
		}
		// The XP bar's count, each time it goes up: saved with the next heartbeat.
		if (body.startsWith(XP_MARKER)) {
			const count = Number(body.slice(XP_MARKER.length).trim())
			if (Number.isFinite(count) && count > 0) {
				open.xpStart ??= count
				open.session.xp = Math.max(0, count - open.xpStart)
			}
			return true
		}

		const [kind, edge] = body.split("-")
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

	// A different name later in the same run means the script switched
	// accounts: from there on it's a run of its own.
	#character(channel: number, open: OpenSession, name: string) {
		if (!name || open.session.character === name) return
		this.#characters.set(channel, name)
		if (open.session.character) {
			const { script, title, skill } = open.session
			this.finish(channel)
			this.begin(channel, script, title, skill)
			this.#open.get(channel)!.session.character = name
		} else {
			open.session.character = name
		}
		this.#save()
	}

	#closePause(open: OpenSession, at: number) {
		if (!open.pause) return
		const ms = Math.max(0, at - open.pauseStart)
		if (open.pause === "break") open.session.breakMs += ms
		else open.session.sleepMs += ms
		// The heartbeat closes and reopens a running pause every minute: those
		// pieces join up into one.
		const pauses = (open.session.pauses ??= [])
		const last = pauses[pauses.length - 1]
		if (last && last.kind === open.pause && last.end === open.pauseStart) last.end = at
		else if (at > open.pauseStart) pauses.push({ kind: open.pause, start: open.pauseStart, end: at })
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

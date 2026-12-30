import { Channel } from "@tauri-apps/api/core"
import { Store } from "./store"
import { stats, STAT_MARKER } from "./stats"

export interface ChannelEntry {
	name: string
	version: number
	stopped: boolean
	stopping: boolean // Stop was pressed; its Simba has not exited yet
	failed: boolean // Simba reported an error: the script stopped because of it
	pause: "" | "break" | "sleep" | "paused" // on a break, asleep or paused right now
	held: boolean // Pause was pressed; "paused" once the script finished its step
	start: number
	finish: number
	clientTitle: string // RSN / window title this ran on
	client: unknown // the WindowMatch, kept so we can restart on the same client
	args: string[] // run args, kept for restart
	skill: string // category key, for the stats
}

export interface LogSegment {
	id: number // stable React key, so trimming old lines doesn't re-render the rest
	text: string
	color: string
	close: boolean
}

const MAX_LOGS = 5000

// What Simba prints when a script ends on an error or doesn't compile, and a
// script's own fatal stop ("[12:00:00]:[RemoteInput]:[Fatal]: ...").
const FAILED = /^(Runtime error:|Error:|Compiling failed)|\]:\[Fatal\]/

// A script can print hundreds of lines a second. Redrawing the log for every
// line managed about 12 lines a second; the rest piled up in memory until the
// launcher, and the PC with it, crawled. Redraw at most this often instead.
const LOG_REDRAW_MS = 100

// "Stopping…" stays up at least this long after a Stop click, so a double
// click can't land on the Close button that takes its place.
const MIN_STOPPING_MS = 800

function parseLogMessage(msg: string): LogSegment[] {
	const segments: LogSegment[] = []

	let color = "FFFFFF"
	let textStart = 0
	let i = 0

	while (i < msg.length - 10) {
		// Marker prefix: 00
		if (msg.charCodeAt(i) !== 0) {
			i++
			continue
		}
		if (msg.charCodeAt(i + 1) !== 0) {
			i++
			continue
		}

		const type = msg.charCodeAt(i + 2)

		// Color change: 001
		if (type === 1) {
			if (i > textStart) {
				segments.push({
					id: 0,
					text: msg.slice(textStart, i),
					color,
					close: false
				})
			}

			const b = msg.charAt(i + 5) + msg.charAt(i + 6)
			const g = msg.charAt(i + 7) + msg.charAt(i + 8)
			const r = msg.charAt(i + 9) + msg.charAt(i + 10)

			color = r + g + b
		}
		// Reset color: 00200000000
		else if (type === 2 && msg.slice(i + 3, i + 11) === "00000000") {
			if (i > textStart) {
				segments.push({
					id: 0,
					text: msg.slice(textStart, i),
					color,
					close: false
				})
			}

			color = "FFFFFF"
		}

		i += 11
		textStart = i
		continue
	}

	// Remaining text
	if (textStart < msg.length) {
		segments.push({
			id: 0,
			text: msg.slice(textStart),
			color,
			close: true
		})
	} else if (segments.length > 0) {
		// Message ended with a marker
		segments[segments.length - 1].close = true
	}

	return segments
}

class ChannelManager extends Store {
	private _logsBuffer: Record<number, LogSegment[]> = {}
	private _nextSegmentId = 0
	private _redrawTimer: ReturnType<typeof setTimeout> | null = null

	private scheduleRedraw() {
		if (this._redrawTimer !== null) return
		this._redrawTimer = setTimeout(() => {
			this._redrawTimer = null
			this.emit()
		}, LOG_REDRAW_MS)
	}

	processes: number[] = []
	channels: Record<number, ChannelEntry> = {}

	async createChannel(
		name: string,
		clientTitle = "",
		client: unknown = null,
		args: string[] = [],
		skill = ""
	): Promise<Channel<string>> {
		const channel = new Channel<string>()
		const id = channel.id

		this._logsBuffer[id] = []
		this.channels[id] = {
			name,
			version: 0,
			stopped: false,
			stopping: false,
			failed: false,
			pause: "",
			held: false,
			start: Date.now(),
			finish: 0,
			clientTitle,
			client,
			args,
			skill
		}
		this.processes = [...this.processes, id]
		// args[3] is the script id (see RunBar).
		if (args[3]) stats.begin(id, args[3], name, skill)

		// A script's last lines (often why it ended) can arrive just after
		// process-finished; its pipe carries nothing else, so keep them.
		channel.onmessage = (msg: string) => {
			this.#markPause(id, msg)
			if (stats.mark(id, msg)) return
			// Simba's last line once the script has ended: the run ends here,
			// whether or not the process lingers.
			if (msg.startsWith("Succesfully executed")) stats.finish(id)
			const entry = this.channels[id]
			if (!entry) {
				return
			}
			if (FAILED.test(msg)) entry.failed = true

			const buffer = this._logsBuffer[id]
			for (const segment of parseLogMessage(msg)) {
				segment.id = this._nextSegmentId++
				buffer.push(segment)
			}

			if (buffer.length > MAX_LOGS) {
				buffer.splice(0, buffer.length - MAX_LOGS)
			}

			entry.version++
			this.scheduleRedraw()
		}

		this.emit()
		return channel
	}

	// The break, sleep and pause markers the scripts print (see stats.ts) tell
	// what a running script is doing.
	#markPause(id: number, msg: string) {
		const at = msg.indexOf(STAT_MARKER)
		const entry = this.channels[id]
		if (at === -1 || !entry) return
		const m = /^(break|sleep|pause)-(start|end)$/.exec(msg.slice(at + STAT_MARKER.length).trim())
		if (!m) return
		const kind = m[1] === "pause" ? "paused" : (m[1] as "break" | "sleep")
		entry.pause = m[2] === "start" ? kind : ""
		this.emit()
	}

	setHeld(id: number, held: boolean) {
		const entry = this.channels[id]
		if (!entry || entry.stopped) return
		entry.held = held
		this.emit()
	}

	markStopping(id: number, stopping = true) {
		const entry = this.channels[id]
		if (!entry || entry.stopped) return
		entry.stopping = stopping
		entry.finish = stopping ? Date.now() : 0
		this.emit()
	}

	stopChannel(id: number) {
		const entry = this.channels[id]
		if (!entry || entry.stopped) return
		const wait = entry.stopping ? entry.finish + MIN_STOPPING_MS - Date.now() : 0
		if (wait > 0) {
			setTimeout(() => this.stopChannel(id), wait)
			return
		}
		entry.stopped = true
		entry.stopping = false
		if (!entry.finish) entry.finish = Date.now()
		stats.finish(id, entry.finish)
		this.emit()
	}

	removeChannel(id: number) {
		if (!this.channels[id]) return
		stats.finish(id)
		delete this._logsBuffer[id]
		delete this.channels[id]
		this.processes = this.processes.filter((item) => item !== id)
		this.emit()
	}

	getLogs(id: number) {
		if (!this.channels[id]) return []
		return this._logsBuffer[id]
	}
}

export const channelManager = new ChannelManager()

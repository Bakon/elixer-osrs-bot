// Development only: runs the launcher UI in a plain browser (no Tauri) on
// sample data, so it can be looked at and screenshotted without touching a
// real client or script. Loaded from main.tsx when there is no Tauri backend.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks"
import { emit } from "@tauri-apps/api/event"
import type { Channel } from "@tauri-apps/api/core"
import { channelManager } from "../lib/channels"
import data from "./preview-data.json"
import pkg from "../../package.json"

const CLIENTS = [
	{ pid: 4120, hwnd: 1, name: "RuneLite", title: "RuneLite - Zezima" },
	{ pid: 5532, hwnd: 2, name: "RuneLite", title: "RuneLite - Iron Elixer" }
]

const idOf = (url: string) => data.scripts.find((s) => s.url === url)?.id ?? url

// This PC's real stats, favorites and recents (see dev-data.mjs); made-up ones
// only where there are none.
async function realData(name: string): Promise<Record<string, unknown>> {
	try {
		const res = await fetch(`/__data/${name}`)
		return res.ok ? await res.json() : {}
	} catch {
		return {}
	}
}
const real = { ...(await realData("library.json")), ...(await realData("stats.json")) }
const REAL = Object.keys(real).length > 0

// The scripts and shared catalog as they are in the repo right now.
async function realText(name: string): Promise<string | null> {
	try {
		const res = await fetch(`/__data/${name}`)
		return res.ok ? await res.text() : null
	} catch {
		return null
	}
}
const realScripts = await realText("scripts").then((text) => (text ? JSON.parse(text) : null))
const realCatalog = await realText("script-library.json")

const store: Record<string, unknown> = REAL ? real : {
	favorites: ["gemstone-crab-slayer.simba", "motherlode-mine.simba", "run-manager.simba"].map(idOf),
	recents: {
		[idOf("motherlode-mine.simba")]: Date.now() - 3_600_000,
		[idOf("gemstone-crab-slayer.simba")]: Date.now() - 7_200_000
	},
	hidden: [],
	lastViewed: idOf("motherlode-mine.simba"),
	sessions: sampleSessions()
}

// A year of made-up playtime for the Stats page.
function sampleSessions() {
	const picks = [
		["motherlode-mine.simba", "Mining (MLM)", "mining"],
		["gemstone-crab-slayer.simba", "Combat (Gemstone Crabs)", "combat"],
		["run-manager.simba", "Farming (Herb & Birdhouse Runs)", "farming"],
		["wintertodt.simba", "Firemaking (Wintertodt)", "firemaking"],
		["herblore.simba", "Herblore", "herblore"],
		["pickpocketer.simba", "Thieving (Pickpocket)", "thieving"]
	]
	const sessions = []
	let seed = 7
	const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
	const now = Date.now()
	for (let day = 300; day >= 0; day--) {
		if (rand() < 0.35) continue
		const runs = 1 + Math.floor(rand() * 3)
		for (let r = 0; r < runs; r++) {
			const [url, title, skill] = picks[Math.floor(rand() * picks.length)]
			const start = now - day * 86_400_000 - rand() * 50_000_000 - 3_600_000
			const length = (0.5 + rand() * 4) * 3_600_000
			const end = Math.min(now, start + length)
			const pauses: { kind: string; start: number; end: number }[] = []
			for (let p = start + (20 + rand() * 40) * 60_000; p < end - 600_000; p += (40 + rand() * 60) * 60_000) {
				pauses.push({ kind: rand() < 0.15 ? "sleep" : "break", start: p, end: Math.min(end, p + (3 + rand() * 12) * 60_000) })
			}
			const pausedMs = (kind: string) => pauses.filter((p) => p.kind === kind).reduce((n, p) => n + p.end - p.start, 0)
			sessions.push({
				script: idOf(url),
				title,
				skill,
				start,
				end,
				breakMs: pausedMs("break"),
				sleepMs: pausedMs("sleep"),
				pauses,
				xp: Math.round(((end - start) / 3_600_000) * (20_000 + rand() * 40_000)),
				character: day > 200 ? "Elix Old" : rand() < 0.75 ? "Elix Iron" : "Elix Alt"
			})
		}
	}
	return sessions
}

// ?update=launcher shows a new launcher waiting on the Update button;
// ?update=scripts puts new scripts in place, with the toast that lists them.
// ?version=2.4.3 is the version of the scripts (runtime/VERSION).
const UPDATE = new URLSearchParams(location.search).get("update")
const VERSION = new URLSearchParams(location.search).get("version") ?? pkg.version
const RELEASE_COMMITS: Record<string, string> = {
	"v2.2.29": "882bbfd96ac772b5cb20841cebb537ff1d729cd5",
	"v2.2.28": "7b74f1f707be143277d5f7163d35d0f29f01c2aa"
}
let pinned: string | null = UPDATE === "pinned" ? "v2.2.28" : null
const UPDATE_NOTES = [
	"Start uses the worlds you typed, no Update Account needed",
	"Mining takes over Gem Miner",
	"Pickpocket takes over Ardy Knights",
	"Sawmill no longer gets stuck on a rune pouch",
	"Antiban mouse move no longer races the next click",
	"Magic (Normals) is now Magic (Normal Spells)"
]

const SHARED_CONFIG = {
	remote_input: { enabled: true },
	antiban: {
		tasks: { enabled: true, camera: true, mouse: true, chat: false, gametabs: true, bank: true },
		breaks: true,
		sleep: { enabled: false }
	},
	keybinds: { enabled: true, esc_close: true, inventory: "ESC", combat: "F1", prayer: "F3", magic: "F4", stats: "F2" },
	max_actions: "0",
	max_time: "0"
}

const LOG = [
	"[Bot]: Starting script",
	"Elixer: using client PID 4120",
	"Elixer: paired with the client",
	"Antiban: camera, mouse, game tabs, bank, breaks",
	"Walking to the upper level",
	"Mining pay-dirt",
	"Depositing pay-dirt in the hopper",
	"\u0000\u00001\u0000\u000000FFFF" + "Golden nugget found!",
	"Fixing a broken strut",
	"Collecting ore from the sack",
	"Banking: Coal x23, Gold ore x6, Mithril ore x4",
	"┌──────────────────────────────────────┐",
	"│ Motherlode Mine                      │",
	"├──────────────────────────────────────┤",
	"│ Runtime          01:12:44            │",
	"│ Pay-dirt         1,284  (1,059 / h)  │",
	"│ Golden nuggets   18                  │",
	"│ Mining XP        81,420  (67.2k / h) │",
	"└──────────────────────────────────────┘",
	"Mining pay-dirt"
]

function feed(channel: Channel<string>, lines: string[]) {
	for (const line of lines) channel.onmessage(line)
}

mockWindows("main")
mockIPC(
	(cmd, payload) => {
		const args = (payload ?? {}) as Record<string, any>
		switch (cmd) {
			case "list_local_scripts":
				return realScripts ?? data.scripts
			case "read_script_library":
				return { author: true, content: realCatalog ?? data.library }
			case "get_executable_path":
				return "C:\\Elixer\\runtime\\Simba64.exe"
			case "list_clients":
				return CLIENTS
			case "list_orphan_scripts":
				return []
			case "run_script": {
				const channel = args.channel as Channel<string>
				setTimeout(() => feed(channel, LOG.slice(0, 7)), 300)
				return null
			}
			case "kill_script":
				setTimeout(() => emit("process-finished", String(args.id)), 400)
				return null
			case "set_script_paused":
				return null
			case "check_update":
				if (UPDATE === "launcher") return { scripts: 0, notes: [], launcher: "v2.2.30" }
				if (UPDATE === "scripts") return { scripts: UPDATE_NOTES.length, notes: UPDATE_NOTES, launcher: null }
				return { scripts: 0, notes: [], launcher: null }
			case "update_scripts":
				return { checked: true, busy: false, updated: UPDATE === "scripts" ? 6 : 0, removed: 0, error: null }
			case "run_update":
				if (UPDATE === "launcher") {
					// Like the real one: refused while a script runs; otherwise the new
					// launcher is put in place and opens (here: the new preview).
					if (Object.values(channelManager.channels).some((c) => !c.stopped))
						return Promise.reject("Stop the running scripts first")
					setTimeout(() => (location.href = "http://localhost:1420/#/scripts"), 4000)
					return new Promise(() => {})
				}
				return { checked: true, busy: false, updated: 0, removed: 0, error: null }
			case "update_status":
				// ?update=pinned: an install from the release zip, held at a release
				return UPDATE === "pinned"
					? { author: false, commit: RELEASE_COMMITS[pinned ?? "v2.2.29"], pinned, version: VERSION }
					: {
							author: REAL && !UPDATE,
							commit: REAL ? "" : RELEASE_COMMITS["v2.2.29"],
							pinned: null,
							version: VERSION
						}
			case "set_version":
				pinned = (args as { tag: string | null }).tag
				return { checked: true, busy: false, updated: 4, removed: 0, error: null, pinned }
			case "list_releases":
				return fetch("https://api.github.com/repos/Bakon/elixer-osrs-bot/releases?per_page=30")
					.then((r) => (r.ok ? r.json() : Promise.reject(r.statusText)))
					.then((list: any[]) =>
						list.map((r) => ({ tag: r.tag_name, date: r.published_at, notes: r.body ?? "", commit: r.target_commitish }))
					)
			case "get_panic_hotkey":
				return "End"
			case "get_shared_config":
				return SHARED_CONFIG
			case "get_elixer_config":
				return { enabled: false, achievements: false, apiKey: "", interval: 60, prompt: "" }
			case "plugin:store|load":
				return 1
			case "plugin:store|get":
				return [store[args.key], args.key in store]
			case "plugin:store|set":
				store[args.key] = args.value
				return null
			case "plugin:app|version":
				return UPDATE === "launcher" ? "2.2.18" : pkg.version
			default:
				return null
		}
	},
	{ shouldMockEvents: true }
)

// A few scripts already running (and one stopped) so every page has content.
// New scripts only go in while nothing runs (and 30s after a stop), so
// ?update=scripts starts none.
async function seed() {
	const now = Date.now()
	const runs = [
		{ name: "Mining (Motherlode Mine)", client: CLIENTS[0], started: 72, stopped: 0 },
		{ name: "Slayer (Gemstone Crab)", client: CLIENTS[1], started: 41, stopped: 0 },
		{ name: "Woodcutting (Redwoods)", client: CLIENTS[0], started: 190, stopped: 95 }
	].filter(() => UPDATE !== "scripts" && !REAL)
	for (const run of runs) {
		const channel = await channelManager.createChannel(run.name, run.client.title, run.client, [])
		const entry = channelManager.channels[channel.id]
		entry.start = now - run.started * 60_000
		feed(channel, LOG)
		if (run.stopped) {
			entry.finish = now - run.stopped * 60_000
			channelManager.stopChannel(channel.id)
		}
	}
}

await seed()

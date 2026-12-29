import { useEffect, useRef, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { Download, RefreshCw } from "lucide-react"
import { useAppData } from "../AppData"
import { channelManager } from "../lib/channels"
import { useStore } from "../lib/store"
import { updates } from "../lib/updates"
import styles from "./social.module.css"

interface UpdateReport {
	checked: boolean
	busy: boolean
	updated: number
	removed: number
	error: string | null
	pinned: string | null // the release the scripts are held at
}

interface UpdateInfo {
	scripts: number
	notes: string[]
	launcher: string | null
}

const CHECK_EVERY_MS = 60 * 60 * 1000
// After a script stops, its client is still being given back for a moment.
const AFTER_STOP_MS = 30 * 1000
const BUSY_RETRY_MS = 60 * 1000
const MAX_NOTES = 15

function noteLines(notes: string[], max: number) {
	const lines = notes.slice(0, max).map((note) => `• ${note}`)
	if (notes.length > max) lines.push(`… and ${notes.length - max} more`)
	return lines
}

function tooltip(info: UpdateInfo | null) {
	if (info?.launcher) {
		return [
			`New launcher: ${info.launcher}`,
			"",
			"Click to update (stop running scripts first; the launcher restarts)"
		].join("\n")
	}
	if (info && info.scripts > 0) {
		return [
			"New scripts, put in place as soon as no script is running:",
			...noteLines(info.notes, MAX_NOTES)
		].join("\n")
	}
	return "Scripts update by themselves while no script is running. Click to check now."
}

// Nothing network-related runs at startup: the launcher only checks in the
// background (silently, so it keeps working offline). New scripts are put in
// place on their own while no script runs, and the Updates page lists what
// changed. With automatic updates off, only a click checks and updates. A
// new launcher marks this button instead: it needs a restart, so that update
// runs only when the button is clicked.
export function UpdateButton() {
	useStore(channelManager)
	useStore(updates)
	const { reload } = useAppData()
	const [busy, setBusy] = useState(false)
	const [note, setNote] = useState("")
	const [info, setInfo] = useState<UpdateInfo | null>(null)
	const [retry, setRetry] = useState(0)
	const applying = useRef(false)

	const running = Object.values(channelManager.channels).some((c) => !c.stopped)
	const ranBefore = channelManager.processes.length > 0
	const pending = !!info && info.scripts > 0

	useEffect(() => {
		if (!updates.auto) return
		const check = () =>
			invoke<UpdateInfo>("check_update")
				.then(setInfo)
				.catch((e) => console.log("update check:", e))
		const first = setTimeout(check, 5000)
		const every = setInterval(check, CHECK_EVERY_MS)
		return () => {
			clearTimeout(first)
			clearInterval(every)
		}
	}, [updates.auto])

	// New scripts go in once nothing runs (the backend checks that again).
	// When it can't yet, the next check or the next stop tries again.
	useEffect(() => {
		if (!updates.auto || !info || !pending || running || busy) return
		const found = info
		const timer = setTimeout(
			async () => {
				if (applying.current) return
				applying.current = true
				try {
					const report = await invoke<UpdateReport>("update_scripts")
					if (report.error) console.log("script update:", report.error)
					// Busy while nothing shows as running: a client still being
					// given back, or a script from before this launcher started.
					if (report.busy) setTimeout(() => setRetry((n) => n + 1), BUSY_RETRY_MS)
					if (report.busy || !report.checked) return
					if (report.updated + report.removed > 0) {
						await reload()
						updates.scriptsUpdated(found.notes)
					}
					if (!report.error) setInfo({ ...found, scripts: 0, notes: [] })
				} catch (e) {
					console.log("script update:", e)
				} finally {
					applying.current = false
				}
			},
			ranBefore ? AFTER_STOP_MS : 0
		)
		return () => clearTimeout(timer)
	}, [info, pending, running, busy, ranBefore, reload, retry, updates.auto])

	const available = !!info?.launcher

	function show(text: string) {
		setNote(text)
		setTimeout(() => setNote((current) => (current === text ? "" : current)), 8000)
	}

	async function update() {
		if (busy) return
		setBusy(true)
		setNote("")
		try {
			// What changed, for the Updates page (no earlier check with automatic updates off).
			const found = info ?? (await invoke<UpdateInfo>("check_update").catch(() => null))
			const report = await invoke<UpdateReport>("run_update")
			const changed = report.updated + report.removed
			if (report.error) console.error("update:", report.error)
			if (!report.checked) {
				show("Git checkout: use git pull")
			} else if (changed > 0) {
				updates.scriptsUpdated(found?.notes ?? [])
				// Reload so the script list picks up new and changed scripts.
				show(`Updated ${changed} file${changed === 1 ? "" : "s"}, reloading…`)
				setTimeout(() => location.reload(), 1500)
			} else if (report.error) {
				show("Update failed (offline?)")
			} else {
				setInfo(null)
				show(report.pinned ? `Scripts held at ${report.pinned}` : "Up to date")
			}
		} catch (e) {
			show(String(e))
		} finally {
			setBusy(false)
		}
	}

	const marked = available && !busy && !note
	return (
		<button
			onClick={update}
			disabled={busy}
			className={styles.update}
			data-available={marked ? "" : undefined}
			aria-label={available ? "Update available" : "Update"}
			title={tooltip(info)}
		>
			<span className={styles.icon}>
				{busy ? <RefreshCw size={14} className={styles.spin} /> : <Download size={14} />}
				{marked && <span className={styles.dot} />}
			</span>
			{busy ? "Updating…" : note || (available ? "Update available" : "Update")}
		</button>
	)
}

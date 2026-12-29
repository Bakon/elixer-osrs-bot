import { useEffect, useRef, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { useAppData } from "../AppData"
import { channelManager } from "../lib/channels"
import { useStore } from "../lib/store"
import { updates, type UpdateInfo, type UpdateReport } from "../lib/updates"

const CHECK_EVERY_MS = 60 * 60 * 1000
// After a script stops, its client is still being given back for a moment.
const AFTER_STOP_MS = 30 * 1000
const BUSY_RETRY_MS = 60 * 1000

// Nothing network-related runs at startup: the launcher only checks in the
// background (silently, so it keeps working offline). New scripts are put in
// place on their own while no script runs, and the Updates page lists what
// changed; the version next to the name shows it happening. A new launcher
// colors that version instead: it needs a restart, so that update runs only
// when it's clicked on the Updates tab. With automatic updates off, none of
// this runs and only that click checks.
export function UpdateWatcher() {
	useStore(channelManager)
	useStore(updates)
	const { reload } = useAppData()
	const [retry, setRetry] = useState(0)
	const applying = useRef(false)

	const running = Object.values(channelManager.channels).some((c) => !c.stopped)
	const ranBefore = channelManager.processes.length > 0
	const info = updates.info
	const pending = !!info && info.scripts > 0

	useEffect(() => {
		if (!updates.auto) return
		const check = () =>
			invoke<UpdateInfo>("check_update")
				.then((found) => updates.setInfo(found))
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
		if (!updates.auto || !info || !pending || running || updates.busy) return
		const found = info
		const timer = setTimeout(
			async () => {
				if (applying.current) return
				applying.current = true
				updates.setApplying(true)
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
					if (!report.error) updates.setInfo({ ...found, scripts: 0, notes: [] })
				} catch (e) {
					console.log("script update:", e)
				} finally {
					applying.current = false
					updates.setApplying(false)
				}
			},
			ranBefore ? AFTER_STOP_MS : 0
		)
		return () => clearTimeout(timer)
	}, [info, pending, running, ranBefore, reload, retry, updates.auto, updates.busy])

	return null
}

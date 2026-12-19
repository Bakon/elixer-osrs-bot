import { useEffect, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { Download, RefreshCw } from "lucide-react"
import styles from "./social.module.css"

interface UpdateReport {
	checked: boolean
	updated: number
	removed: number
	error: string | null
}

interface UpdateInfo {
	scripts: number
	notes: string[]
	launcher: string | null
}

const CHECK_EVERY_MS = 60 * 60 * 1000
const MAX_NOTES = 15

function whatsNew(info: UpdateInfo) {
	const lines: string[] = []
	if (info.scripts > 0) {
		lines.push(`${info.scripts} script file${info.scripts === 1 ? "" : "s"} changed:`)
		for (const note of info.notes.slice(0, MAX_NOTES)) lines.push(`• ${note}`)
		if (info.notes.length > MAX_NOTES) lines.push(`… and ${info.notes.length - MAX_NOTES} more`)
	}
	if (info.launcher) lines.push(`New launcher: ${info.launcher}`)
	lines.push("", "Click to update (stop running scripts first)")
	return lines.join("\n")
}

// Nothing is downloaded on its own: the launcher only checks in the background
// (silently, so it keeps working offline) whether something newer exists and
// marks this button. The update itself runs only when it is clicked.
export function UpdateButton() {
	const [busy, setBusy] = useState(false)
	const [note, setNote] = useState("")
	const [info, setInfo] = useState<UpdateInfo | null>(null)

	useEffect(() => {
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
	}, [])

	const available = !!info && (info.scripts > 0 || !!info.launcher)

	function show(text: string) {
		setNote(text)
		setTimeout(() => setNote((current) => (current === text ? "" : current)), 8000)
	}

	async function update() {
		if (busy) return
		setBusy(true)
		setNote("")
		try {
			const report = await invoke<UpdateReport>("run_update")
			const changed = report.updated + report.removed
			if (report.error) console.error("update:", report.error)
			if (!report.checked) {
				show("Git checkout: use git pull")
			} else if (changed > 0) {
				// Reload so the script list picks up new and changed scripts.
				show(`Updated ${changed} file${changed === 1 ? "" : "s"}, reloading…`)
				setTimeout(() => location.reload(), 1500)
			} else if (report.error) {
				show("Update failed (offline?)")
			} else {
				setInfo(null)
				show("Up to date")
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
			className={styles.social}
			aria-label={available ? "Update available" : "Update scripts"}
			title={
				available && info
					? whatsNew(info)
					: "Download the latest scripts from GitHub (stop running scripts first)"
			}
		>
			<span className={styles.icon}>
				{busy ? <RefreshCw size={18} className={styles.spin} /> : <Download size={18} />}
				{marked && <span className={styles.dot} />}
			</span>
			<span className={`${styles.note} ${marked ? styles.available : ""}`}>
				{busy ? "Updating…" : note || (available ? "Update available" : "Update")}
			</span>
		</button>
	)
}

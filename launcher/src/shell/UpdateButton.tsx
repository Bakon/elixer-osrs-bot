import { useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { Download, RefreshCw } from "lucide-react"
import styles from "./social.module.css"

interface UpdateReport {
	checked: boolean
	updated: number
	removed: number
	error: string | null
}

// The launcher never goes online by itself: scripts (and a newer launcher
// release) are only pulled from GitHub when this is clicked.
export function UpdateButton() {
	const [busy, setBusy] = useState(false)
	const [note, setNote] = useState("")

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
				show("Up to date")
			}
		} catch (e) {
			show(String(e))
		} finally {
			setBusy(false)
		}
	}

	return (
		<button
			onClick={update}
			disabled={busy}
			className={styles.social}
			aria-label="Update scripts"
			title="Download the latest scripts from GitHub (stop running scripts first)"
		>
			{busy ? <RefreshCw size={18} className={styles.spin} /> : <Download size={18} />}
			<span className={styles.note}>{busy ? "Updating…" : note || "Update"}</span>
		</button>
	)
}

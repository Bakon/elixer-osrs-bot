import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import { invoke } from "@tauri-apps/api/core"
import { Check, ChevronDown, Eye, Monitor, Play, RefreshCw } from "lucide-react"
import { channelManager } from "../../lib/channels"
import { clientDisplay, clientLabel, clients } from "../../lib/clients"
import { library } from "../../lib/library"
import { names } from "../../lib/names"
import { stats } from "../../lib/stats"
import { useStore } from "../../lib/store"
import { toasts } from "../../lib/toasts"
import type { ScriptEx } from "../../lib/types/collection"
import { displayCategory, displayTitle } from "./display"
import styles from "./RunBar.module.css"

// Client picker, refresh, show client and Run, as one unit.
export function RunBar({ script }: { script: ScriptEx }) {
	useStore(clients)
	useStore(names)
	useStore(stats)
	const navigate = useNavigate()
	const [open, setOpen] = useState(false)
	const [refreshing, setRefreshing] = useState(false)
	const [starting, setStarting] = useState(false)
	const menu = useRef<HTMLDivElement>(null)

	const client = clients.selected
	const canRun = !!client && !starting

	async function run() {
		if (!client || starting) return
		setStarting(true)
		// The script is already on disk under Simba/Scripts, so it runs from
		// there: the local Simba build, the local Includes, no refresh token.
		const args = [script.url, "local", "none", script.id, script.protected.revision.toString(), ""]
		try {
			await invoke("set_client", { client })
			const channel = await channelManager.createChannel(
				displayTitle(script),
				clientLabel(client),
				client,
				args,
				displayCategory(script).key
			)
			try {
				await invoke("run_script", { args, channel })
			} catch (e) {
				// e.g. a different library generation is already running
				channelManager.stopChannel(channel.id)
				toasts.error(String(e))
				return
			}
			await library.recordRun(script.id)
			navigate("/running/" + channel.id)
		} finally {
			setStarting(false)
		}
	}

	async function refresh() {
		setRefreshing(true)
		await clients.refresh()
		setRefreshing(false)
	}

	// Ctrl+Enter runs.
	const runRef = useRef(run)
	runRef.current = run
	useEffect(() => {
		function onKey(e: KeyboardEvent) {
			if (e.key === "Enter" && e.ctrlKey && !e.altKey && !e.shiftKey) {
				e.preventDefault()
				void runRef.current()
			}
		}
		window.addEventListener("keydown", onKey)
		return () => window.removeEventListener("keydown", onKey)
	}, [])

	// Close the client menu on a click elsewhere or Escape.
	useEffect(() => {
		if (!open) return
		function onDown(e: MouseEvent) {
			if (!menu.current?.contains(e.target as Node)) setOpen(false)
		}
		function onKey(e: KeyboardEvent) {
			if (e.key === "Escape") setOpen(false)
		}
		window.addEventListener("mousedown", onDown)
		window.addEventListener("keydown", onKey)
		return () => {
			window.removeEventListener("mousedown", onDown)
			window.removeEventListener("keydown", onKey)
		}
	}, [open])

	return (
		<div className={styles.runbar} role="group" aria-label="Run this script">
			<div className={styles.picker} ref={menu}>
				<button
					className={styles.client}
					data-empty={client ? undefined : ""}
					title="Game client to run on"
					onClick={() => {
						if (!open) void clients.refresh()
						setOpen(!open)
					}}
				>
					<Monitor size={14} />
					<span className={styles.clientName}>
						{client ? clientDisplay(client) : "Select a client"}
					</span>
					<ChevronDown size={12} />
				</button>
				{open && (
					<ul className={styles.menu} role="listbox">
						{clients.list.length === 0 ? (
							<li className={styles.menuEmpty}>No game clients open</li>
						) : (
							clients.list.map((c) => (
								<li key={c.pid}>
									<button
										className={styles.option}
										role="option"
										aria-selected={c.pid === client?.pid}
										onClick={async () => {
											setOpen(false)
											await clients.select(c)
										}}
									>
										<span className={styles.clientName}>{clientDisplay(c)}</span>
										{c.pid === client?.pid && <Check size={13} />}
									</button>
								</li>
							))
						)}
					</ul>
				)}
			</div>

			<span className={styles.sep} />

			<button className={styles.iconBtn} title="Refresh clients" onClick={refresh}>
				<RefreshCw size={14} className={refreshing ? styles.spin : undefined} />
			</button>
			<button
				className={styles.iconBtn}
				title="Show client"
				disabled={!client}
				onClick={async () => await invoke("show_client")}
			>
				<Eye size={14} />
			</button>

			<button
				className={styles.run}
				disabled={!canRun}
				title={client ? `Run on ${clientDisplay(client)} (Ctrl+Enter)` : "Select a client first"}
				onClick={run}
			>
				<Play size={12} fill="currentColor" />
				<span>Run</span>
			</button>
		</div>
	)
}

import { useEffect, useState } from "react"
import { Link, Outlet, useMatch, useNavigate } from "react-router-dom"
import { invoke, type Channel } from "@tauri-apps/api/core"
import { Clock, Copy, Monitor, Pause, Play, RotateCcw, Square, X } from "lucide-react"
import { channelManager } from "../../lib/channels"
import { clientDisplay, type ClientWindow } from "../../lib/clients"
import { names } from "../../lib/names"
import { stats } from "../../lib/stats"
import { useStore } from "../../lib/store"
import { toasts } from "../../lib/toasts"
import { SearchInput } from "../../components/SearchInput"
import { Switch } from "../../components/Switch"
import frame from "../../shell/Frame.module.css"
import styles from "./RunningLayout.module.css"

function getRuntime(start: number, finish: number): string {
	const totalSeconds = Math.max(0, Math.floor((finish - start) / 1000))
	const hours = Math.floor(totalSeconds / 3600)
	const minutes = Math.floor((totalSeconds % 3600) / 60)
	const seconds = totalSeconds % 60
	return [hours, minutes, seconds].map((n) => n.toString().padStart(2, "0")).join(":")
}

export function RunningLayout() {
	useStore(channelManager)
	useStore(names)
	useStore(stats)
	const navigate = useNavigate()

	const match = useMatch("/running/:slug")
	const process = Number(match?.params.slug ?? NaN)
	const channel = channelManager.channels[process]

	const [search, setSearch] = useState("")
	const [now, setNow] = useState(Date.now())
	const [copied, setCopied] = useState(false)

	useEffect(() => {
		const interval = setInterval(() => setNow(Date.now()), 1000)
		return () => clearInterval(interval)
	}, [])

	// Realtime list of open game clients, so they show up (with RSN) even before
	// a script runs on them.
	const [liveClients, setLiveClients] = useState<ClientWindow[]>([])
	// Scripts still running from a previous launcher session. No logs — the
	// pipes died with the old launcher — but they can be seen and stopped.
	const [orphans, setOrphans] = useState<{ pid: number; script: string }[]>([])
	useEffect(() => {
		let live = true
		async function refreshClients() {
			try {
				const clients = (await invoke("list_clients")) as ClientWindow[]
				if (live) setLiveClients(clients)
			} catch {
				/* ignore */
			}
			try {
				const found = (await invoke("list_orphan_scripts")) as { pid: number; script: string }[]
				if (live) setOrphans(found)
			} catch {
				/* ignore */
			}
		}
		refreshClients()
		const interval = setInterval(refreshClients, 3000)
		return () => {
			live = false
			clearInterval(interval)
		}
	}, [])

	async function killOrphan(pid: number) {
		try {
			await invoke("kill_orphan_script", { pid })
			setOrphans((prev) => prev.filter((o) => o.pid !== pid))
		} catch (err) {
			toasts.error(String(err))
		}
	}

	// Shows it stopping right away. It counts as stopped (Close, Restart) once
	// its Simba has exited, when process-finished arrives.
	async function stop(id: number) {
		channelManager.markStopping(id)
		try {
			await invoke("kill_script", { id })
		} catch (err) {
			channelManager.markStopping(id, false)
			toasts.error(String(err))
		}
	}

	// Pause lets the script finish what it's doing, then it waits and leaves the
	// client alone; the "Paused" it prints tells when that point is reached.
	async function togglePause(id: number) {
		const e = channelManager.channels[id]
		if (!e) return
		const held = !e.held
		channelManager.setHeld(id, held)
		try {
			await invoke("set_script_paused", { id, paused: held })
		} catch (err) {
			channelManager.setHeld(id, !held)
			toasts.error(String(err))
		}
	}

	// Re-run a stopped script on the same client it ran on before.
	async function restart(id: number) {
		const e = channelManager.channels[id]
		if (!e) return
		let ch: Channel<string> | undefined
		try {
			if (e.client) await invoke("set_client", { client: e.client })
			ch = await channelManager.createChannel(e.name, e.clientTitle, e.client, e.args, e.skill)
			await invoke("run_script", { args: e.args, channel: ch })
			channelManager.removeChannel(id)
			navigate("/running/" + ch.id)
		} catch (err) {
			if (ch) channelManager.removeChannel(ch.id)
			toasts.error(String(err))
		}
	}

	async function copyLog() {
		const lines = channelManager
			.getLogs(process)
			.map((log) => (log.close ? log.text + "\n" : log.text + " "))
		await navigator.clipboard.writeText(lines.join(""))
		setCopied(true)
		setTimeout(() => setCopied(false), 1500)
	}

	// The client a channel runs on: the open window with its PID, else the
	// window as it was when the script started.
	const clientOf = (id: number) => {
		const c = channelManager.channels[id]?.client as ClientWindow | null | undefined
		if (!c) return undefined
		return liveClients.find((l) => l.pid === c.pid) ?? c
	}

	// Group running/stopped processes by the client (PID) they run on. Open
	// clients without a script yet still appear (as an empty group).
	const q = search.trim().toLowerCase()
	const map = new Map<string, { title: string; running: number[]; stopped: number[] }>()
	const ensure = (key: string, title: string) => {
		if (!map.has(key)) map.set(key, { title, running: [], stopped: [] })
		return map.get(key)!
	}
	if (!q) for (const c of liveClients) ensure(String(c.pid), clientDisplay(c))
	for (const id of channelManager.processes) {
		const e = channelManager.channels[id]
		if (!e) continue
		if (q && !e.name.toLowerCase().includes(q)) continue
		const c = clientOf(id)
		const g = c
			? ensure(String(c.pid), clientDisplay(c))
			: ensure(e.clientTitle || "Unknown client", e.clientTitle || "Unknown client")
		if (e.stopped || e.stopping) g.stopped.push(id)
		else g.running.push(id)
	}
	const groups = [...map.entries()].map(([key, v]) => ({ key, ...v }))
	const channelClient = channel ? clientOf(process) : undefined
	const shownOrphans = orphans.filter((o) => !q || o.script.toLowerCase().includes(q))

	const isRunning = !!channel && !channel.stopped && !channel.stopping
	const state = !channel
		? ""
		: isRunning
			? "live"
			: channel.stopping
				? "stopping"
				: channel.failed
					? "failed"
					: "stopped"

	return (
		<>
			<aside className={frame.nav}>
				<SearchInput
					value={search}
					onChange={setSearch}
					placeholder="Search running scripts"
					slashFocus
				/>

				<div className={`${frame.scroll} ${styles.groups}`}>
					{groups.map((group) => (
						<section key={group.key}>
							<h2 className={styles.groupHead} title={group.title}>
								<Monitor size={13} />
								<span className={frame.truncate}>{group.title}</span>
							</h2>
							<ul>
								{[...group.running, ...group.stopped].map((id) => {
									const e = channelManager.channels[id]
									const running = !e.stopped && !e.stopping
									const doing = running
										? e.pause === "paused"
											? "Paused"
											: e.held
												? "Pausing"
												: e.pause === "break"
													? "Breaking"
													: e.pause === "sleep"
														? "Sleeping"
														: "Running"
										: e.stopping
											? "Stopping"
											: e.failed
												? "Errored"
												: "Stopped"
									return (
										<li key={id}>
											<Link
												to={`/running/${id}`}
												className={frame.row}
												data-selected={process === id ? "" : undefined}
												data-stopped={running ? undefined : ""}
												title={
													running ? "Running" : e.stopping ? "Stopping" : e.failed ? "Stopped by an error" : "Stopped"
												}
											>
												<span
													className={styles.dot}
													data-state={
														running ? "live" : e.stopping ? "stopping" : e.failed ? "failed" : "stopped"
													}
												/>
												<span className={frame.truncate}>{e.name}</span>
												<span className={styles.doing} data-doing={doing}>
													{doing}
												</span>
												{e.stopped && !e.stopping && (
													<button
														className={styles.mini}
														title="Restart on the same client"
														onClick={(ev) => {
															ev.preventDefault()
															ev.stopPropagation()
															void restart(id)
														}}
													>
														<RotateCcw size={13} />
													</button>
												)}
											</Link>
										</li>
									)
								})}
								{group.running.length === 0 && group.stopped.length === 0 && (
									<li className={styles.groupEmpty}>Nothing running on this client</li>
								)}
							</ul>
						</section>
					))}

					{shownOrphans.length > 0 && (
						<section>
							<h2
								className={styles.groupHead}
								title="Scripts still running from a previous launcher session"
							>
								<RotateCcw size={13} />
								<span className={frame.truncate}>Previous session</span>
							</h2>
							<ul>
								{shownOrphans.map((o) => (
									<li
										key={o.pid}
										className={frame.row}
										title="Logs are unavailable for scripts started before this launcher session"
									>
										<span className={styles.dot} data-state="live" />
										<span className={frame.truncate}>{o.script}</span>
										<button
											className={styles.mini}
											title="Stop this script"
											onClick={() => killOrphan(o.pid)}
										>
											<Square size={12} />
										</button>
									</li>
								))}
							</ul>
						</section>
					)}

					{groups.length === 0 && shownOrphans.length === 0 && (
						<p className={frame.empty}>{q ? "No matches." : "No game clients open."}</p>
					)}

					<div className={styles.namesToggle}>
						<span>Show character names</span>
						<Switch checked={names.shown} onChange={(on) => names.set(on)} aria-label="Show character names" />
					</div>
				</div>
			</aside>

			<main className={frame.panel}>
				{channel && (
					<header className={styles.head}>
						<span
							className={styles.dot}
							data-state={state}
							title={state === "failed" ? "Stopped by an error" : state}
						/>
						<h1 className={styles.title} title={channel.name}>
							{channel.name}
						</h1>
						{(channelClient || channel.clientTitle) && (
							<span className={styles.chip} title="Game client">
								<Monitor size={12} />
								{channelClient ? clientDisplay(channelClient) : channel.clientTitle}
							</span>
						)}
						<span className={styles.spacer} />
						<span className={styles.clock} title="Runtime">
							<Clock size={13} />
							{getRuntime(channel.start, isRunning ? now : channel.finish || now)}
						</span>
						<button className={styles.btn} title="Copy the whole log" onClick={copyLog}>
							<Copy size={13} />
							{copied ? "Copied" : "Copy log"}
						</button>
						{isRunning && (
							<button
								className={styles.btn}
								title={
									channel.held
										? "Let the script carry on"
										: "The script finishes what it's doing, then waits and leaves the client to you"
								}
								onClick={() => togglePause(process)}
							>
								{channel.held ? <Play size={12} /> : <Pause size={12} />}
								{channel.held ? (channel.pause === "paused" ? "Resume" : "Pausing…") : "Pause"}
							</button>
						)}
						{isRunning ? (
							<button className={`${styles.btn} ${styles.stop}`} onClick={() => stop(process)}>
								<Square size={11} fill="currentColor" />
								Stop
							</button>
						) : channel.stopping ? (
							<button className={styles.btn} disabled>
								<Square size={11} />
								Stopping…
							</button>
						) : (
							<>
								<button
									className={styles.btn}
									title="Run it again on the same client"
									onClick={() => restart(process)}
								>
									<RotateCcw size={13} />
									Restart
								</button>
								<button
									className={styles.btn}
									title="Remove this log"
									onClick={() => {
										channelManager.removeChannel(process)
										navigate("/running")
									}}
								>
									<X size={13} />
									Close
								</button>
							</>
						)}
					</header>
				)}

				<div
					id="running-container"
					className={styles.console}
					data-active={channel ? "" : undefined}
				>
					<Outlet />
				</div>
			</main>
		</>
	)
}

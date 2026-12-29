import { useEffect, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { getVersion } from "@tauri-apps/api/app"
import { RefreshCw } from "lucide-react"
import { useAppData } from "../../AppData"
import { Button } from "../../components/Button"
import { Markdown } from "../../components/Markdown"
import { Switch } from "../../components/Switch"
import { channelManager } from "../../lib/channels"
import { toasts } from "../../lib/toasts"
import { updates, type UpdateEntry } from "../../lib/updates"
import { useStore } from "../../lib/store"
import frame from "../../shell/Frame.module.css"
import styles from "./UpdatesPage.module.css"

interface UpdateStatus {
	author: boolean
	commit: string
	pinned: string | null
}

interface UpdateReport {
	updated: number
	removed: number
}

interface Release {
	tag: string
	date: string
	notes: string
	commit: string
}

// Older runtimes lack what this launcher relies on (giving the client back
// after a stop); older launchers can't hold scripts at a release (they update
// them to the latest by themselves). Neither is offered.
const FIRST_PICKABLE_SCRIPTS = "2.2.12"
const FIRST_PICKABLE_LAUNCHER = "2.2.30"

function atLeast(tag: string, min: string) {
	const a = tag.replace(/^v/, "").split(".").map(Number)
	const b = min.split(".").map(Number)
	for (let i = 0; i < 3; i++) {
		if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0)
	}
	return true
}

// The part of a release's text about what changed; older releases also
// explain which file to download, which doesn't matter here.
function whatsNew(notes: string) {
	const at = notes.indexOf("**What's new**")
	return (at === -1 ? notes : notes.slice(at + "**What's new**".length)).trim()
}

function when(t: number | string) {
	return new Date(t).toLocaleString("en-GB", {
		day: "numeric",
		month: "short",
		year: "numeric",
		hour: "2-digit",
		minute: "2-digit"
	})
}

function day(t: number | string) {
	return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
}

export function UpdatesPage() {
	useStore(updates)
	useStore(channelManager)
	const { reload } = useAppData()
	const [version, setVersion] = useState("")
	const [status, setStatus] = useState<UpdateStatus | null>(null)
	const [releases, setReleases] = useState<Release[] | null>(null)
	const [failed, setFailed] = useState(false)
	const [loading, setLoading] = useState(false)
	// what is being switched to ("scripts:v2.2.28", "launcher:v2.2.30", ...)
	const [switching, setSwitching] = useState<string | null>(null)
	// "New" stays on what was new when the page opened.
	const [seenAt] = useState(updates.seen)

	const running = Object.values(channelManager.channels).some((c) => !c.stopped)

	// Only this page goes online, and only once it's opened.
	function loadReleases() {
		setLoading(true)
		setFailed(false)
		invoke<Release[]>("list_releases")
			.then(setReleases)
			.catch((e) => {
				console.log("releases:", e)
				setFailed(true)
			})
			.finally(() => setLoading(false))
	}

	function loadStatus() {
		return invoke<UpdateStatus>("update_status").then(setStatus).catch(console.error)
	}

	useEffect(() => {
		getVersion().then(setVersion).catch(console.error)
		loadStatus()
		loadReleases()
	}, [])

	// What's listed here counts as seen once the page has been open a moment.
	useEffect(() => {
		const timer = setTimeout(() => updates.markSeen(), 1500)
		return () => clearTimeout(timer)
	}, [updates.log.length])

	// A release's scripts, held there; without a tag back to the latest.
	async function pickScripts(tag: string | null) {
		setSwitching(`scripts:${tag ?? "latest"}`)
		try {
			const report = await invoke<UpdateReport>("set_scripts_version", { tag })
			updates.scriptsSet(tag)
			await loadStatus()
			if (report.updated + report.removed > 0) await reload()
		} catch (e) {
			toasts.error(String(e))
		} finally {
			setSwitching(null)
		}
	}

	// Swaps the launcher and restarts into it, so this only returns on failure.
	async function pickLauncher(tag: string) {
		setSwitching(`launcher:${tag}`)
		try {
			await invoke("set_launcher_version", { tag })
		} catch (e) {
			toasts.error(String(e))
			setSwitching(null)
		}
	}

	const author = status?.author ?? true
	const newLauncher = updates.info?.launcher
	const blocked = running ? "Stop the running scripts first" : undefined
	const scriptsRelease = status?.pinned
		? releases?.find((r) => r.tag === status.pinned)
		: status?.commit
			? releases?.find((r) => r.commit === status.commit)
			: undefined
	const scripts = !status
		? "…"
		: status.author
			? "Development copy (git)"
			: status.pinned
				? `${status.pinned} (held)`
				: scriptsRelease
					? scriptsRelease.tag
					: status.commit
						? status.commit.slice(0, 7)
						: "Unknown"

	return (
		<>
			<aside className={frame.nav}>
				<span className={frame.eyebrow}>This PC</span>
				<dl className={styles.facts}>
					<dt>Launcher</dt>
					<dd>{version ? `v${version}` : "…"}</dd>
					<dt>Scripts</dt>
					<dd>{scripts}</dd>
				</dl>
				{!author && (
					<div className={styles.asideAction}>
						<Button
							size="sm"
							grow
							preset={newLauncher ? "filled" : "outlined"}
							disabled={updates.busy || !!switching}
							title={newLauncher ? "The launcher restarts; stop running scripts first" : undefined}
							onClick={() => updates.run()}
						>
							{updates.busy ? (
								<>
									<RefreshCw size={13} className={styles.spin} />
									Updating…
								</>
							) : newLauncher ? (
								`Update to ${newLauncher}`
							) : (
								"Check for updates"
							)}
						</Button>
					</div>
				)}
				{!author && updates.note && <p className={styles.asideNote}>{updates.note}</p>}

				<span className={`${frame.eyebrow} ${styles.group}`}>Updates</span>
				<label className={styles.toggle}>
					<span className={styles.toggleText}>
						<span>Automatic updates</span>
						<span className={styles.toggleNote}>
							Checks every hour and puts new scripts in place while nothing runs. Off: nothing checks
							until you click Check for updates.
						</span>
					</span>
					<Switch checked={updates.auto} onChange={(on) => updates.setAuto(on)} aria-label="Automatic updates" />
				</label>

				<span className={`${frame.eyebrow} ${styles.group}`}>Versions</span>
				<p className={styles.asideNote}>
					{author
						? "This is the development copy: its scripts follow git and the launcher is its own build."
						: `Pick the scripts or the launcher of any release in the list. Scripts you pick stay at that release until you go back to the latest. Scripts before v${FIRST_PICKABLE_SCRIPTS} and launchers before v${FIRST_PICKABLE_LAUNCHER} can't be picked.`}
				</p>
				{!author && status?.pinned && (
					<div className={styles.asideAction}>
						<Button
							size="sm"
							grow
							disabled={!!switching || running}
							title={blocked}
							onClick={() => pickScripts(null)}
						>
							{switching === "scripts:latest" ? "Updating…" : "Back to the latest scripts"}
						</Button>
					</div>
				)}
			</aside>

			<main className={frame.panel}>
				<div className={styles.scroll}>
					<div className={styles.page}>
						<header className={styles.head}>
							<h2 className={styles.title}>Updates</h2>
							<p className={styles.note}>What updates changed on this PC, and every release.</p>
						</header>

						<section className={styles.card}>
							<div className={styles.cardHead}>On this PC</div>
							{updates.log.length === 0 ? (
								<p className={styles.empty}>No updates yet. Every update from now on is listed here.</p>
							) : (
								updates.log.map((e) => <Entry key={`${e.at}-${e.kind}`} entry={e} fresh={e.at > seenAt} />)
							)}
						</section>

						<section className={styles.card}>
							<div className={styles.cardHead}>
								<span>Releases</span>
								<button className={styles.reload} onClick={loadReleases} disabled={loading} title="Load again">
									<RefreshCw size={13} className={loading ? styles.spin : undefined} />
								</button>
							</div>
							{failed ? (
								<p className={styles.empty}>Couldn't load the releases (offline?).</p>
							) : !releases ? (
								<p className={styles.empty}>Loading…</p>
							) : (
								releases.map((r) => {
									const myScripts = !author && scriptsRelease?.tag === r.tag
									const myLauncher = r.tag === `v${version}`
									const scriptsPick = !myScripts && atLeast(r.tag, FIRST_PICKABLE_SCRIPTS)
									const launcherPick = !myLauncher && atLeast(r.tag, FIRST_PICKABLE_LAUNCHER)
									return (
										<div key={r.tag} className={styles.release}>
											<div className={styles.releaseHead}>
												<span className={styles.tag}>{r.tag}</span>
												{myLauncher && <span className={styles.current}>Your launcher</span>}
												{myScripts && <span className={styles.current}>Your scripts</span>}
												<span className={styles.date}>{day(r.date)}</span>
											</div>
											<div className={styles.notes}>
												<Markdown source={whatsNew(r.notes)} />
											</div>
											{!author && (scriptsPick || launcherPick) && (
												<div className={styles.actions}>
													{scriptsPick && (
														<Button
															size="xs"
															disabled={!!switching || running}
															title={blocked}
															onClick={() => pickScripts(r.tag)}
														>
															{switching === `scripts:${r.tag}` ? "Switching…" : "Use these scripts"}
														</Button>
													)}
													{launcherPick && (
														<Button
															size="xs"
															disabled={!!switching || running}
															title={blocked ?? "The launcher restarts"}
															onClick={() => pickLauncher(r.tag)}
														>
															{switching === `launcher:${r.tag}` ? "Switching…" : "Use this launcher"}
														</Button>
													)}
												</div>
											)}
										</div>
									)
								})
							)}
						</section>
					</div>
				</div>
			</main>
		</>
	)
}

function title(entry: UpdateEntry) {
	if (entry.kind === "launcher") return `Launcher changed to v${entry.version}`
	if (entry.kind === "pin") return entry.version ? `Scripts set to ${entry.version}` : "Scripts back to the latest"
	return "Scripts updated"
}

function Entry({ entry, fresh }: { entry: UpdateEntry; fresh: boolean }) {
	return (
		<div className={styles.entry} data-fresh={fresh ? "" : undefined}>
			<div className={styles.releaseHead}>
				<span className={styles.tag}>{title(entry)}</span>
				{fresh && <span className={styles.current}>New</span>}
				<span className={styles.date}>{when(entry.at)}</span>
			</div>
			{entry.notes.length > 0 && (
				<ul className={styles.list}>
					{entry.notes.map((n, i) => (
						<li key={i}>{n}</li>
					))}
				</ul>
			)}
		</div>
	)
}

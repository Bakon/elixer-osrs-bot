import { useEffect, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { getVersion } from "@tauri-apps/api/app"
import { Check, RefreshCw, RotateCcw } from "lucide-react"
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

// Older launchers can't hold a version (they update the scripts by themselves),
// so a release from before this keeps the launcher and only its scripts go in.
// Updates on this PC listed at first, and how many more each "Show older" adds
const LOG_SHOWN = 5

const FIRST_VERSION = "2.2.30"
// Older runtimes lack what this launcher relies on (giving the client back
// after a stop).
const FIRST_SCRIPTS = "2.2.12"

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
	const [logShown, setLogShown] = useState(LOG_SHOWN)
	const [loading, setLoading] = useState(false)
	// the version being switched to ("latest" for back to the latest)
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

	// A release's launcher and scripts, held there; without a tag back to the
	// latest. Another launcher restarts the app, so then this doesn't return.
	async function pickVersion(tag: string | null) {
		setSwitching(tag ?? "latest")
		try {
			const report = await invoke<UpdateReport>("set_version", { tag })
			await updates.syncPin()
			await loadStatus()
			if (report.updated + report.removed > 0) await reload()
		} catch (e) {
			toasts.error(String(e))
		} finally {
			setSwitching(null)
		}
	}

	const author = status?.author ?? true
	const newLauncher = updates.info?.launcher
	const blocked = running ? "Stop the running scripts first" : undefined
	// Held at a release, or else the launcher's (its scripts follow the latest).
	const mine = status?.pinned ?? `v${version}`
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
				{!author && status?.pinned && (
					<div className={styles.asideAction}>
						<Button
							size="sm"
							grow
							disabled={!!switching || running}
							title={blocked ?? "The latest launcher and scripts; the launcher restarts if it's older"}
							onClick={() => pickVersion(null)}
						>
							{switching === "latest" ? (
								<>
									<RefreshCw size={13} className={styles.spin} />
									Updating…
								</>
							) : (
								"Back to the latest"
							)}
						</Button>
					</div>
				)}
				{!author && !status?.pinned && (
					<div className={styles.asideAction}>
						<Button
							size="sm"
							grow
							preset={newLauncher && !updates.note ? "filled" : "outlined"}
							className={styles.check}
							data-tone={updates.busy ? undefined : updates.noteTone || undefined}
							disabled={updates.busy || !!switching}
							title={newLauncher ? "The launcher restarts; stop running scripts first" : undefined}
							onClick={() => updates.run()}
						>
							{updates.busy ? (
								<>
									<RefreshCw size={13} className={styles.spin} />
									{newLauncher ? "Updating…" : "Checking…"}
								</>
							) : updates.note ? (
								<>
									{updates.noteTone === "ok" && <Check size={14} />}
									{updates.note}
								</>
							) : newLauncher ? (
								`Update to ${newLauncher}`
							) : (
								"Check for updates"
							)}
						</Button>
					</div>
				)}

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
						: `Go back to an older release with Use this version next to it: its launcher and scripts stay until you click Back to the latest. Before v${FIRST_VERSION} only the scripts go back, since older launchers can't stay on a version.`}
				</p>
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
								updates.log
									.slice(0, logShown)
									.map((e) => <Entry key={`${e.at}-${e.kind}`} entry={e} fresh={e.at > seenAt} />)
							)}
							{logShown < updates.log.length && (
								<button className={styles.more} onClick={() => setLogShown((n) => n + LOG_SHOWN)}>
									Show older ({updates.log.length - logShown} more)
								</button>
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
									const yours = !author && r.tag === mine
									const pickable = !author && !yours && atLeast(r.tag, FIRST_SCRIPTS)
									const scriptsOnly = !atLeast(r.tag, FIRST_VERSION)
									return (
										<div key={r.tag} className={styles.release}>
											<div className={styles.releaseHead}>
												<span className={styles.tag}>{r.tag}</span>
												{yours && <span className={styles.current}>Your version</span>}
												{pickable && (
													<button
														className={styles.use}
														data-busy={switching === r.tag ? "" : undefined}
														disabled={!!switching || running}
														title={
															blocked ??
															(scriptsOnly
																? "Puts this release's scripts in place and keeps them there. Your launcher stays: launchers this old can't stay on a version."
																: "Puts this release's launcher and scripts in place and keeps them there")
														}
														onClick={() => pickVersion(r.tag)}
													>
														{switching === r.tag ? (
															<RefreshCw size={12} className={styles.spin} />
														) : (
															<RotateCcw size={12} />
														)}
														{switching === r.tag ? "Switching…" : "Use this version"}
													</button>
												)}
												<span className={styles.date}>{day(r.date)}</span>
											</div>
											<div className={styles.notes}>
												<Markdown source={whatsNew(r.notes)} />
											</div>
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
	if (entry.kind === "pin") return entry.version ? `Version set to ${entry.version}` : "Back to the latest version"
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

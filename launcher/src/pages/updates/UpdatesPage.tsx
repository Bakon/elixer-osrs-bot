import { useEffect, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { getVersion } from "@tauri-apps/api/app"
import { RefreshCw } from "lucide-react"
import { Markdown } from "../../components/Markdown"
import { Switch } from "../../components/Switch"
import { updates, type UpdateEntry } from "../../lib/updates"
import { useStore } from "../../lib/store"
import frame from "../../shell/Frame.module.css"
import styles from "./UpdatesPage.module.css"

interface UpdateStatus {
	author: boolean
	commit: string
}

interface Release {
	tag: string
	date: string
	notes: string
	commit: string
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
	const [version, setVersion] = useState("")
	const [status, setStatus] = useState<UpdateStatus | null>(null)
	const [releases, setReleases] = useState<Release[] | null>(null)
	const [failed, setFailed] = useState(false)
	const [loading, setLoading] = useState(false)
	// "New" stays on what was new when the page opened.
	const [seenAt] = useState(updates.seen)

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

	useEffect(() => {
		getVersion().then(setVersion).catch(console.error)
		invoke<UpdateStatus>("update_status").then(setStatus).catch(console.error)
		loadReleases()
	}, [])

	// What's listed here counts as seen once the page has been open a moment.
	useEffect(() => {
		const timer = setTimeout(() => updates.markSeen(), 1500)
		return () => clearTimeout(timer)
	}, [updates.log.length])

	const scriptsRelease = status?.commit ? releases?.find((r) => r.commit === status.commit) : undefined
	const scripts = !status
		? "…"
		: status.author
			? "Development copy (git)"
			: scriptsRelease
				? scriptsRelease.tag
				: status.commit
					? `${status.commit.slice(0, 7)}${releases ? " (newer than the last release)" : ""}`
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

				<span className={`${frame.eyebrow} ${styles.group}`}>Updates</span>
				<label className={styles.toggle}>
					<span className={styles.toggleText}>
						<span>Automatic updates</span>
						<span className={styles.toggleNote}>
							Checks every hour and puts new scripts in place while nothing runs. Off: only the Update
							button checks.
						</span>
					</span>
					<Switch checked={updates.auto} onChange={(on) => updates.setAuto(on)} aria-label="Automatic updates" />
				</label>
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
								releases.map((r) => (
									<div key={r.tag} className={styles.release}>
										<div className={styles.releaseHead}>
											<span className={styles.tag}>{r.tag}</span>
											{r.tag === `v${version}` && <span className={styles.current}>This launcher</span>}
											<span className={styles.date}>{day(r.date)}</span>
										</div>
										<div className={styles.notes}>
											<Markdown source={whatsNew(r.notes)} />
										</div>
									</div>
								))
							)}
						</section>
					</div>
				</div>
			</main>
		</>
	)
}

function Entry({ entry, fresh }: { entry: UpdateEntry; fresh: boolean }) {
	return (
		<div className={styles.entry} data-fresh={fresh ? "" : undefined}>
			<div className={styles.releaseHead}>
				<span className={styles.tag}>
					{entry.kind === "launcher" ? `Launcher updated to v${entry.version}` : "Scripts updated"}
				</span>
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

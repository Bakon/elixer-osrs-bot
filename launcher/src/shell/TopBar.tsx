import { useEffect, useState } from "react"
import { NavLink, useNavigate } from "react-router-dom"
import { getVersion } from "@tauri-apps/api/app"
import { ChartColumn, Check, History, LayoutList, RefreshCw, SlidersHorizontal, SquareTerminal } from "lucide-react"
import { channelManager } from "../lib/channels"
import { updates } from "../lib/updates"
import { useStore } from "../lib/store"
import { UpdateWatcher } from "./UpdateWatcher"
import styles from "./TopBar.module.css"

const TABS = [
	{ to: "/scripts", label: "Scripts", icon: LayoutList },
	{ to: "/running", label: "Running", icon: SquareTerminal },
	{ to: "/updates", label: "Updates", icon: History },
	// From here on the tabs sit on the right.
	{ to: "/stats", label: "Stats", icon: ChartColumn, right: true },
	{ to: "/settings", label: "Settings", icon: SlidersHorizontal }
]

export function TopBar() {
	useStore(channelManager)
	useStore(updates)
	const navigate = useNavigate()
	const [version, setVersion] = useState("")

	useEffect(() => {
		getVersion().then(setVersion).catch(console.error)
	}, [])

	// The version shows what updates are doing: putting new scripts in place,
	// just did, or a new launcher waiting for a click.
	const versionState = updates.busy || updates.applying
		? "updating"
		: updates.justUpdated
			? "updated"
			: updates.info?.launcher
				? "new"
				: undefined

	// The Updates tab always has a dot, so nothing shifts when it lights up:
	// green while updating or just updated, gold when there's something new.
	const updatesDot =
		updates.busy || updates.applying || updates.justUpdated
			? "working"
			: updates.unseen || updates.info?.launcher
				? "new"
				: undefined

	const running = Object.values(channelManager.channels).filter(
		(c) => !c.stopped && !c.stopping
	).length

	// Ctrl+1/2/3 switch tabs.
	useEffect(() => {
		function onKey(e: KeyboardEvent) {
			if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return
			const tab = TABS[Number(e.key) - 1]
			if (!tab) return
			e.preventDefault()
			navigate(tab.to)
		}
		window.addEventListener("keydown", onKey)
		return () => window.removeEventListener("keydown", onKey)
	}, [navigate])

	return (
		<header className={styles.topbar}>
			<div className={styles.brand}>
				<NavLink to="/scripts" className={styles.home}>
					<img src="/favicon.png" alt="" />
					<span>Elixer</span>
				</NavLink>
				<NavLink
					to="/updates"
					className={styles.version}
					data-state={versionState}
					title={
						versionState === "new"
							? `New launcher ${updates.info?.launcher}: click to update`
							: versionState === "updating"
								? "Updating the scripts…"
								: versionState === "updated"
									? "Scripts updated: see what changed"
									: "Launcher version: updates and what changed"
					}
				>
					{version && `v${version}`}
					{versionState === "new" && ` → ${updates.info?.launcher}`}
					{versionState === "updating" && <RefreshCw size={11} className={styles.spin} />}
					{versionState === "updated" && (
						<>
							<Check size={12} />
							updated
						</>
					)}
				</NavLink>
			</div>

			<nav className={styles.tabs} aria-label="Main">
				{TABS.map((tab, i) => (
					<NavLink
						key={tab.to}
						to={tab.to}
						className={({ isActive }) => (isActive ? `${styles.tab} ${styles.active}` : styles.tab)}
						title={`${tab.label} (Ctrl+${i + 1})`}
						data-right={"right" in tab ? "" : undefined}
					>
						<tab.icon size={14} />
						{tab.label}
						{tab.to === "/running" && (
							<span
								className={styles.count}
								data-zero={running === 0 ? "" : undefined}
								title={`${running} script${running === 1 ? "" : "s"} running`}
							>
								<span className={styles.countDot} />
								{running}
							</span>
						)}
						{tab.to === "/updates" && (
							<span
								className={styles.updatesDot}
								data-state={updatesDot}
								title={
									updatesDot === "working"
										? "Updating, or just updated"
										: updates.info?.launcher
											? `New launcher: ${updates.info.launcher}`
											: updatesDot === "new"
												? "New changes since you last looked"
												: "Up to date"
								}
							/>
						)}
					</NavLink>
				))}
			</nav>

			<UpdateWatcher />
		</header>
	)
}

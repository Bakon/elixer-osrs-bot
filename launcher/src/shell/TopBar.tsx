import { useEffect, useState } from "react"
import { NavLink, useNavigate } from "react-router-dom"
import { getVersion } from "@tauri-apps/api/app"
import { ChartColumn, Check, History, LayoutList, RefreshCw, SlidersHorizontal, SquareTerminal } from "lucide-react"
import { channelManager } from "../lib/channels"
import { updates, versionLabel } from "../lib/updates"
import { useStore } from "../lib/store"
import { UpdateWatcher } from "./UpdateWatcher"
import styles from "./TopBar.module.css"

const TABS = [
	{ to: "/scripts", label: "Scripts", icon: LayoutList },
	{ to: "/running", label: "Running", icon: SquareTerminal },
	{ to: "/updates", label: "Updates", icon: History },
	{ to: "/stats", label: "Stats", icon: ChartColumn },
	// From here on the tabs sit on the right.
	{ to: "/settings", label: "Settings", icon: SlidersHorizontal, right: true }
]

export function TopBar() {
	useStore(channelManager)
	useStore(updates)
	const navigate = useNavigate()
	const [version, setVersion] = useState("")

	useEffect(() => {
		getVersion().then(setVersion).catch(console.error)
	}, [])

	// The version shows what updates are doing: updating, the scripts or the
	// launcher just updated, or a new launcher waiting for a click.
	const versionState = updates.busy || updates.applying
		? "updating"
		: updates.justUpdated
			? "updated"
			: updates.info?.launcher
				? "new"
				: undefined

	// Running and Updates always have a status dot, so nothing shifts when it
	// lights up: green while scripts run. Updates: gold while an update is
	// there to put in place, breathing while updating, green for a moment after.
	const updateDot =
		updates.busy || updates.applying
			? "updating"
			: updates.justUpdated
				? "on"
				: updates.info?.launcher || (updates.info?.scripts ?? 0) > 0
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
							? `New launcher ${versionLabel(updates.info?.launcher ?? "")}: click to update`
							: versionState === "updating"
								? "Updating…"
								: versionState === "updated"
									? "Updated: see what changed"
									: "Version: updates and what changed"
					}
				>
					{(updates.runtimeVersion || version) && versionLabel(updates.runtimeVersion || version)}
					{versionState === "new" && (
						<>
							{` → ${versionLabel(updates.info?.launcher ?? "")}`}
							<span className={styles.versionNote}>Launcher update</span>
						</>
					)}
					{versionState === "updating" && <RefreshCw size={11} className={styles.spin} />}
					{versionState === "updated" && (
						<>
							<Check size={12} />
							{updates.justUpdated === "launcher" ? "Launcher updated" : "Scripts updated"}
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
								className={styles.dot}
								data-state={running > 0 ? "on" : undefined}
								title={running > 0 ? `${running} script${running === 1 ? "" : "s"} running` : "Nothing running"}
							/>
						)}
						{tab.to === "/updates" && (
							<span
								className={styles.dot}
								data-state={updateDot}
								title={
									updateDot === "updating"
										? "Updating…"
										: updateDot === "on"
											? "Just updated"
											: updateDot === "new"
												? updates.info?.launcher
													? `New launcher: ${updates.info.launcher}`
													: "New scripts, put in place once nothing runs"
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

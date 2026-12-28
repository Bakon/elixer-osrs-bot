import { useEffect } from "react"
import { NavLink, useNavigate } from "react-router-dom"
import { ChartColumn, LayoutList, SlidersHorizontal, SquareTerminal } from "lucide-react"
import { channelManager } from "../lib/channels"
import { useStore } from "../lib/store"
import { UpdateButton } from "./UpdateButton"
import styles from "./TopBar.module.css"

const TABS = [
	{ to: "/scripts", label: "Scripts", icon: LayoutList },
	{ to: "/running", label: "Running", icon: SquareTerminal },
	{ to: "/stats", label: "Stats", icon: ChartColumn },
	{ to: "/settings", label: "Settings", icon: SlidersHorizontal }
]

export function TopBar() {
	useStore(channelManager)
	const navigate = useNavigate()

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
			<NavLink to="/scripts" className={styles.brand}>
				<img src="/favicon.png" alt="" />
				<span>Elixer Scripts</span>
			</NavLink>

			<nav className={styles.tabs} aria-label="Main">
				{TABS.map((tab, i) => (
					<NavLink
						key={tab.to}
						to={tab.to}
						className={({ isActive }) => (isActive ? `${styles.tab} ${styles.active}` : styles.tab)}
						title={`${tab.label} (Ctrl+${i + 1})`}
					>
						<tab.icon size={14} />
						{tab.label}
						{tab.to === "/running" && running > 0 && (
							<span
								className={styles.count}
								title={`${running} script${running === 1 ? "" : "s"} running`}
							>
								<span className={styles.countDot} />
								{running}
							</span>
						)}
					</NavLink>
				))}
			</nav>

			<div className={styles.actions}>
				<UpdateButton />
			</div>
		</header>
	)
}

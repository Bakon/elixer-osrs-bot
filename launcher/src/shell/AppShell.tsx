import { useEffect, useState, type CSSProperties, type PointerEvent } from "react"
import { Outlet } from "react-router-dom"
import { clients } from "../lib/clients"
import { TopBar } from "./TopBar"
import styles from "./AppShell.module.css"

const NAV_WIDTH_KEY = "navWidth"
const NAV_MIN = 200

function clampNav(x: number) {
	return Math.round(Math.min(Math.max(x, NAV_MIN), window.innerWidth * 0.6))
}

// Top bar over two columns: each page puts its navigator and its workspace
// panel straight into the grid. The document itself never scrolls. The
// navigator's width can be dragged at its edge (double-click resets it).
export function AppShell() {
	const [navWidth, setNavWidth] = useState<number | null>(
		() => Number(localStorage.getItem(NAV_WIDTH_KEY)) || null
	)
	const [resizing, setResizing] = useState(false)

	useEffect(() => {
		void clients.load()
	}, [])

	function startResize(e: PointerEvent<HTMLDivElement>) {
		if (e.button !== 0) return
		e.preventDefault()
		setResizing(true)
		const move = (ev: globalThis.PointerEvent) => setNavWidth(clampNav(ev.clientX))
		const up = (ev: globalThis.PointerEvent) => {
			window.removeEventListener("pointermove", move)
			window.removeEventListener("pointerup", up)
			setResizing(false)
			localStorage.setItem(NAV_WIDTH_KEY, String(clampNav(ev.clientX)))
		}
		window.addEventListener("pointermove", move)
		window.addEventListener("pointerup", up)
	}

	function resetWidth() {
		setNavWidth(null)
		localStorage.removeItem(NAV_WIDTH_KEY)
	}

	const style = navWidth ? ({ "--nav-w": `min(${navWidth}px, 60vw)` } as CSSProperties) : undefined

	return (
		<div className={styles.shell} style={style} data-resizing={resizing ? "" : undefined}>
			<TopBar />
			<Outlet />
			<div
				className={styles.resizer}
				title="Drag to resize, double-click to reset"
				onPointerDown={startResize}
				onDoubleClick={resetWidth}
			/>
		</div>
	)
}

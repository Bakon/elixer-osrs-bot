// The "Show character names" switch, at the bottom of a page's sidebar.
import { names } from "../lib/names"
import { useStore } from "../lib/store"
import { Switch } from "./Switch"
import styles from "./NamesToggle.module.css"

export function NamesToggle() {
	useStore(names)
	return (
		<div className={styles.toggle}>
			<span>Show character names</span>
			<Switch checked={names.shown} onChange={(on) => names.set(on)} aria-label="Show character names" />
		</div>
	)
}

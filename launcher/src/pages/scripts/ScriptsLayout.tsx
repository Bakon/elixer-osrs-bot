import { useMemo, useState } from "react"
import { Link, Outlet, useMatch } from "react-router-dom"
import { ChevronDown, ChevronUp, EyeOff, Grid3x3, Star } from "lucide-react"
import { CATEGORIES, categorySkills, ORDERED_CATEGORIES } from "../../lib/categories"
import { library } from "../../lib/library"
import { useStore } from "../../lib/store"
import { isUtility } from "../../lib/scripts"
import type { ScriptEx } from "../../lib/types/collection"
import { useAppData } from "../../AppData"
import { SearchInput } from "../../components/SearchInput"
import { VerdictGlyph } from "../../components/VerdictGlyph"
import { compareScripts, displayCategory, displayTitle, scriptOrder } from "./display"
import frame from "../../shell/Frame.module.css"
import styles from "./ScriptsLayout.module.css"

type ListFilter = "all" | "favorites" | "hidden"

const EMPTY_MESSAGES: Record<ListFilter, string> = {
	all: "No scripts found.",
	favorites: "No favorites yet. Click the star next to a script.",
	hidden: "No hidden scripts."
}

export function ScriptsLayout() {
	const { scripts } = useAppData()
	useStore(library)
	const selected = useMatch("/scripts/:slug")?.params.slug

	const [search, setSearch] = useState("")
	const [filter, setFilter] = useState<ListFilter>("all")
	const [skillFilter, setSkillFilter] = useState<string | null>(null) // category key, or null = all skills
	const [skillOpen, setSkillOpen] = useState(false)

	// Script counts per skill. The panel always shows every skill, like
	// in-game; skills without scripts are dimmed.
	const skillCounts = useMemo(() => {
		const counts: Record<string, number> = {}
		for (const s of scripts) {
			if (isUtility(s) || library.isHidden(s.id) || !library.isAvailable(s.id)) continue
			for (const k of categorySkills(displayCategory(s).key)) counts[k] = (counts[k] ?? 0) + 1
		}
		return counts
	}, [scripts, library.version])

	const order = useMemo(() => scriptOrder(scripts), [scripts, library.version])

	const q = search.trim().toLowerCase()
	let filtered = scripts.filter((s) => {
		if (isUtility(s)) return false // setup tools live under Settings
		if (!library.isAvailable(s.id)) return false // disabled by the author
		if (filter === "hidden") {
			if (!library.isHidden(s.id)) return false
		} else if (library.isHidden(s.id)) {
			return false
		}
		const cat = displayCategory(s)
		if (skillFilter && !categorySkills(cat.key).includes(skillFilter)) return false
		if (!q) return true
		return displayTitle(s).toLowerCase().includes(q) || cat.name.toLowerCase().includes(q)
	})
	if (filter === "favorites") {
		filtered = filtered.filter((s) => library.isFavorite(s.id))
		filtered = library.favoritesManual
			? filtered.sort((a, b) => library.favoriteRank(a.id) - library.favoriteRank(b.id))
			: filtered.sort(compareScripts)
	} else {
		filtered = filtered.sort(compareScripts)
	}

	const views: { key: ListFilter; label: string; show: boolean }[] = [
		{ key: "all", label: "All", show: true },
		{ key: "hidden", label: "Hidden", show: library.hidden.length > 0 }
	]

	function pickSkill(key: string) {
		setSkillFilter(skillFilter === key ? null : key)
		setSkillOpen(false)
	}

	const activeSkill = skillFilter ? CATEGORIES[skillFilter] : null

	return (
		<>
			<aside className={frame.nav}>
				<SearchInput value={search} onChange={setSearch} placeholder="Search scripts" slashFocus />

				<div className={styles.views}>
					{views
						.filter((v) => v.show)
						.map((v) => (
							<button
								key={v.key}
								className={styles.view}
								data-active={filter === v.key ? "" : undefined}
								onClick={() => setFilter(v.key)}
							>
								{v.label}
							</button>
						))}
					<button
						className={styles.view}
						data-active={filter === "favorites" ? "" : undefined}
						data-fav=""
						title={filter === "favorites" ? "Favorites (click to show all)" : "Favorites"}
						aria-label="Favorites"
						onClick={() => setFilter(filter === "favorites" ? "all" : "favorites")}
					>
						<Star size={14} fill={filter === "favorites" ? "currentColor" : "none"} />
					</button>
					<button
						className={styles.skillTrigger}
						data-open={skillOpen ? "" : undefined}
						data-active={activeSkill ? "" : undefined}
						title={activeSkill ? `Showing ${activeSkill.name} only` : "Filter by skill"}
						onClick={() => setSkillOpen(!skillOpen)}
					>
						{activeSkill ? (
							<img src={activeSkill.icon} alt={activeSkill.name} className={styles.triggerIcon} />
						) : (
							<Grid3x3 size={14} />
						)}
						<ChevronDown size={12} className={styles.chev} />
					</button>
				</div>

				{skillOpen && (
					/* OSRS skills-panel order, 3 columns, icon only (name and count in the tooltip) */
					<div className={styles.skills} aria-label="Filter by skill">
						{ORDERED_CATEGORIES.map((cat) => {
							const count = skillCounts[cat.key] ?? 0
							return (
								<button
									key={cat.key}
									className={styles.skill}
									data-active={skillFilter === cat.key ? "" : undefined}
									disabled={count === 0}
									title={`${cat.name} · ${count === 0 ? "no" : count} script${count === 1 ? "" : "s"}${
										skillFilter === cat.key ? " (click to show all)" : ""
									}`}
									onClick={() => pickSkill(cat.key)}
								>
									<img src={cat.icon} alt={cat.name} />
								</button>
							)
						})}
					</div>
				)}

				<ul className={frame.scroll}>
					{filtered.length === 0 ? (
						<li className={frame.empty}>{EMPTY_MESSAGES[filter]}</li>
					) : (
						filtered.map((script, i) => (
							<Row
								key={script.id}
								script={script}
								selected={script.id === selected}
								showReorder={filter === "favorites"}
								prevId={filtered[i - 1]?.id}
								nextId={filtered[i + 1]?.id}
								order={order}
							/>
						))
					)}
				</ul>
			</aside>

			<Outlet />
		</>
	)
}

function Row({
	script,
	selected,
	showReorder,
	prevId,
	nextId,
	order
}: {
	script: ScriptEx
	selected: boolean
	showReorder: boolean
	prevId?: string
	nextId?: string
	order: string[]
}) {
	const cat = displayCategory(script)
	const favorite = library.isFavorite(script.id)
	const disabled = library.isDisabled(script.id)

	function stop(e: React.MouseEvent) {
		e.preventDefault()
		e.stopPropagation()
	}

	return (
		<li>
			<Link
				to={`/scripts/${script.id}`}
				className={`${frame.row} ${styles.row}`}
				data-selected={selected ? "" : undefined}
				data-off={disabled ? "" : undefined}
				title={disabled ? "Disabled for other users" : undefined}
			>
				<span className={styles.rowIcon}>
					<img src={cat.icon} alt={cat.name} title={cat.name} />
				</span>
				<span className={frame.truncate}>{displayTitle(script)}</span>
				<span className={styles.rowEnd}>
					{showReorder && (
						<span className={styles.reorder}>
							<button
								title="Move up"
								disabled={!prevId}
								onClick={async (e) => {
									stop(e)
									if (prevId) await library.moveFavorite(script.id, prevId, order)
								}}
							>
								<ChevronUp size={12} />
							</button>
							<button
								title="Move down"
								disabled={!nextId}
								onClick={async (e) => {
									stop(e)
									if (nextId) await library.moveFavorite(script.id, nextId, order)
								}}
							>
								<ChevronDown size={12} />
							</button>
						</span>
					)}
					{disabled && <EyeOff size={13} className={styles.offMark} />}
					{library.verdicts[script.id] && <VerdictGlyph verdict={library.verdicts[script.id]} />}
					<button
						className={styles.star}
						data-active={favorite ? "" : undefined}
						title={favorite ? "Remove from favorites" : "Add to favorites"}
						onClick={async (e) => {
							stop(e)
							await library.toggleFavorite(script.id, order)
						}}
					>
						<Star size={13} fill={favorite ? "currentColor" : "none"} />
					</button>
				</span>
			</Link>
		</li>
	)
}

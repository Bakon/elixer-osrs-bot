import { useMemo, useState } from "react"
import { ChevronLeft, User, X } from "lucide-react"
import { CATEGORIES } from "../../lib/categories"
import { Select } from "../../components/Field"
import { Switch } from "../../components/Switch"
import { stats, type Session } from "../../lib/stats"
import { useStore } from "../../lib/store"
import { library } from "../../lib/library"
import { useAppData } from "../../AppData"
import { displayCategory, displayTitle } from "../scripts/display"
import frame from "../../shell/Frame.module.css"
import styles from "./StatsPage.module.css"

const DAY = 86_400_000
const WEEKS = 53
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const WEEKDAYS = ["Mon", "", "Wed", "", "Fri", "", ""]

interface Totals {
	total: number
	breaks: number
	sleeps: number
	runs: number
}

const emptyTotals = (): Totals => ({ total: 0, breaks: 0, sleeps: 0, runs: 0 })

// Shorter runs (a quick test, a start that stopped right away) still add their
// time but don't count as a run.
const MIN_RUN_MS = 6 * 60_000

function countsAsRun(s: Session) {
	return s.end - s.start >= MIN_RUN_MS
}

function active(t: Totals) {
	return Math.max(0, t.total - t.breaks - t.sleeps)
}

export function formatHours(ms: number) {
	const minutes = Math.round(ms / 60_000)
	if (minutes < 60) return `${minutes}m`
	const h = Math.floor(minutes / 60)
	const m = minutes % 60
	return h >= 100 || m === 0 ? `${h}h` : `${h}h ${m}m`
}

function startOfDay(t: number) {
	const d = new Date(t)
	d.setHours(0, 0, 0, 0)
	return d.getTime()
}

function nextDay(t: number) {
	const d = new Date(t)
	d.setDate(d.getDate() + 1)
	return d.getTime() // handles DST days of 23 or 25 hours
}

// Adds the part of a session that falls inside [from, to), splitting breaks
// and sleeps in proportion.
function addSpan(t: Totals, s: Session, from: number, to: number) {
	const start = Math.max(s.start, from)
	const end = Math.min(s.end, to)
	if (end <= start) return
	const share = s.end > s.start ? (end - start) / (s.end - s.start) : 0
	t.total += end - start
	t.breaks += s.breakMs * share
	t.sleeps += s.sleepMs * share
}

// Character names stay hidden until asked for, so a screenshot doesn't show
// them: off each time the launcher starts, kept while it runs.
let namesShown = false

interface Account {
	key: string
	name: string // the name it was last seen under
	names: string[]
	number: number // shown instead of the name while names are hidden
	last: number
}

export function StatsPage() {
	useStore(stats)
	useStore(library)
	const { scripts } = useAppData()
	const [skill, setSkill] = useState<string | null>(null)
	const [account, setAccount] = useState<string | null>(null)
	const [day, setDay] = useState<number | null>(null)
	const [showNames, setShowNamesState] = useState(namesShown)
	const setShowNames = (on: boolean) => {
		namesShown = on
		setShowNamesState(on)
	}

	// The heatmap's first column starts on a Monday, 52 weeks before this week.
	const today = startOfDay(Date.now())
	const weekday = (new Date(today).getDay() + 6) % 7 // Mon = 0
	const firstDay = startOfDay(today - (weekday + (WEEKS - 1) * 7) * DAY + DAY / 2)
	const rangeEnd = nextDay(today)

	const byId = useMemo(() => new Map(scripts.map((s) => [s.id, s])), [scripts])

	// Current title and skill when the script still exists, else as recorded.
	const resolved = useMemo(
		() =>
			stats.sessions.map((s) => {
				const script = byId.get(s.script)
				return {
					session: s,
					title: script ? displayTitle(script) : s.title,
					skill: script ? displayCategory(script).key : s.skill,
					account: s.character ? stats.accountOf(s.character) : null
				}
			}),
		[stats.version, library.version, byId]
	)

	// Every account, numbered in the order it first ran.
	const accounts = useMemo(() => {
		const map = new Map<string, Account>()
		for (const s of [...stats.sessions].sort((a, b) => a.start - b.start)) {
			if (!s.character) continue
			const key = stats.accountOf(s.character)
			const a = map.get(key) ?? { key, name: s.character, names: [], number: map.size + 1, last: 0 }
			if (!a.names.includes(s.character)) a.names.push(s.character)
			if (s.end >= a.last) {
				a.last = s.end
				a.name = s.character
			}
			map.set(key, a)
		}
		return map
	}, [stats.version])
	const label = (key: string) => {
		const a = accounts.get(key)
		if (!a) return "Account"
		return showNames ? a.name : `Account ${a.number}`
	}
	const selected = account ? accounts.get(account) : undefined

	const inRange = resolved.filter((r) => r.session.end > firstDay)

	// Each list counts what the other one's choice leaves in.
	const skillMap = new Map<string, Totals>()
	for (const r of inRange) {
		if (account && r.account !== account) continue
		const t = skillMap.get(r.skill) ?? emptyTotals()
		addSpan(t, r.session, firstDay, rangeEnd)
		if (countsAsRun(r.session)) t.runs++
		skillMap.set(r.skill, t)
	}
	const skills = [...skillMap.entries()].sort((a, b) => b[1].total - a[1].total)

	const accountMap = new Map<string, Totals>()
	for (const r of inRange) {
		if (!r.account || (skill && r.skill !== skill)) continue
		const t = accountMap.get(r.account) ?? emptyTotals()
		addSpan(t, r.session, firstDay, rangeEnd)
		accountMap.set(r.account, t)
	}
	const accountList = [...accountMap.entries()].sort((a, b) => b[1].total - a[1].total)

	const filtered = inRange.filter((r) => (!skill || r.skill === skill) && (!account || r.account === account))

	const days = new Map<number, Totals>()
	for (const r of filtered) {
		for (let d = startOfDay(Math.max(r.session.start, firstDay)); d < r.session.end; d = nextDay(d)) {
			const t = days.get(d) ?? emptyTotals()
			addSpan(t, r.session, d, nextDay(d))
			days.set(d, t)
		}
	}

	// A clicked day narrows the tiles and tables down to that day.
	const from = day ?? firstDay
	const to = day === null ? rangeEnd : nextDay(day)
	const shown = filtered.filter((r) => r.session.end > from && r.session.start < to)

	const totals = emptyTotals()
	const activities = new Map<string, { title: string; skill: string; t: Totals }>()
	for (const r of shown) {
		addSpan(totals, r.session, from, to)
		if (countsAsRun(r.session)) totals.runs++

		const a = activities.get(r.session.script) ?? { title: r.title, skill: r.skill, t: emptyTotals() }
		addSpan(a.t, r.session, from, to)
		if (countsAsRun(r.session)) a.t.runs++
		activities.set(r.session.script, a)
	}
	const activityList = [...activities.values()].sort((a, b) => b.t.total - a.t.total)

	const dayRuns =
		day === null
			? []
			: [...shown]
					.sort((a, b) => a.session.start - b.session.start)
					.map((r) => {
						const t = emptyTotals()
						addSpan(t, r.session, from, to)
						return { r, t }
					})

	const columns: { day: number; t?: Totals }[][] = []
	for (let w = 0, d = firstDay; w < WEEKS; w++) {
		const column = []
		for (let i = 0; i < 7; i++, d = nextDay(d)) column.push({ day: d, t: d <= today ? days.get(d) : undefined })
		columns.push(column)
	}

	// A month label sits on the week it starts in; one that would touch the
	// next label (a month that only just started in the first column) is left out.
	const monthLabels = columns.map((col, i) => {
		const month = new Date(col[0].day).getMonth()
		return i === 0 || new Date(columns[i - 1][0].day).getMonth() !== month ? MONTHS[month] : ""
	})
	for (let i = 0; i < monthLabels.length; i++) {
		if (monthLabels[i] && monthLabels.slice(i + 1, i + 3).some(Boolean)) monthLabels[i] = ""
	}

	const activeDays = [...days.entries()].filter(([d, t]) => d >= from && d < to && t.total > 0).length
	const scope = (skill ? (CATEGORIES[skill]?.name ?? "Other") : "All skills") + (account ? ` · ${label(account)}` : "")
	const others = [...accounts.values()].filter((a) => a.key !== account).sort((a, b) => a.name.localeCompare(b.name))

	return (
		<>
			<aside className={frame.nav}>
				<span className={frame.eyebrow}>Last 12 months</span>
				<ul className={frame.scroll}>
					<li>
						<button
							className={`${frame.row} ${styles.skillRow}`}
							data-selected={skill === null ? "" : undefined}
							onClick={() => setSkill(null)}
						>
							<span className={styles.rowIcon}>
								<img src="/skills/Stats.png" alt="" />
							</span>
							<span className={frame.truncate}>All skills</span>
							<span className={styles.rowHours}>{formatHours(skills.reduce((n, [, t]) => n + t.total, 0))}</span>
						</button>
					</li>
					{skills.map(([key, t]) => {
						const cat = CATEGORIES[key]
						return (
							<li key={key}>
								<button
									className={`${frame.row} ${styles.skillRow}`}
									data-selected={skill === key ? "" : undefined}
									onClick={() => setSkill(skill === key ? null : key)}
								>
									<span className={styles.rowIcon}>{cat && <img src={cat.icon} alt="" />}</span>
									<span className={frame.truncate}>{cat?.name ?? "Other"}</span>
									<span className={styles.rowHours}>{formatHours(t.total)}</span>
								</button>
							</li>
						)
					})}
					{accountList.length > 0 && (
						<>
							<li className={styles.groupHead}>
								<span className={frame.eyebrow}>Accounts</span>
							</li>
							{accountList.map(([key, t]) => (
								<li key={key}>
									<button
										className={`${frame.row} ${styles.skillRow}`}
										data-selected={account === key ? "" : undefined}
										onClick={() => setAccount(account === key ? null : key)}
									>
										<span className={styles.rowIcon}>
											<User size={14} />
										</span>
										<span className={frame.truncate}>{label(key)}</span>
										<span className={styles.rowHours}>{formatHours(t.total)}</span>
									</button>
								</li>
							))}
							<li className={styles.namesToggle}>
								<span>Show character names</span>
								<Switch checked={showNames} onChange={setShowNames} aria-label="Show character names" />
							</li>
						</>
					)}
				</ul>
			</aside>

			<main className={frame.panel}>
				<div className={styles.scroll}>
					<div className={styles.page}>
						<header className={styles.head}>
							{day !== null && (
								<button className={styles.back} onClick={() => setDay(null)}>
									<ChevronLeft size={14} />
									Last 12 months
								</button>
							)}
							<h2 className={styles.title}>{day === null ? scope : longDate(day)}</h2>
							<p className={styles.note}>
								{day === null
									? "Time scripts ran on this PC over the last 12 months. Several clients at once add up."
									: `${scope}. Several clients at once add up.`}
							</p>
							{selected && showNames && (selected.names.length > 1 || others.length > 0) && (
								<div className={styles.accountBar}>
									{selected.names
										.filter((n) => n !== selected.name)
										.map((n) => (
											<button
												key={n}
												className={styles.alias}
												title="Not the same account: split it off"
												onClick={() => {
													const rest = stats.split(n)
													if (n === selected.key) setAccount(rest)
												}}
											>
												Was {n}
												<X size={11} />
											</button>
										))}
									{others.length > 0 && (
										<Select
											className={styles.merge}
											value=""
											onChange={(e) => {
												const other = e.target.value
												if (!other) return
												stats.merge(selected.key, other)
												setAccount(stats.accountOf(other))
											}}
										>
											<option value="">Name change? Same account as…</option>
											{others.map((o) => (
												<option key={o.key} value={o.key}>
													{o.name}
												</option>
											))}
										</Select>
									)}
								</div>
							)}
						</header>

						<div className={styles.tiles}>
							<Tile label="Total" value={formatHours(totals.total)} sub={`${totals.runs} runs`} />
							<Tile
								label="Active"
								value={formatHours(active(totals))}
								sub={
									day === null
										? `${activeDays} day${activeDays === 1 ? "" : "s"}`
										: percent(active(totals), totals.total)
								}
								accent
							/>
							<Tile label="Breaks" value={formatHours(totals.breaks)} sub={percent(totals.breaks, totals.total)} />
							<Tile label="Sleeps" value={formatHours(totals.sleeps)} sub={percent(totals.sleeps, totals.total)} />
						</div>

						<section className={styles.card}>
							<div className={styles.heatmap}>
								<div className={styles.weekdays}>
									{WEEKDAYS.map((d, i) => (
										<span key={i}>{d}</span>
									))}
								</div>
								<div className={styles.weeks}>
									<div className={styles.months}>
										{monthLabels.map((label, i) => (
											<span key={i}>{i < WEEKS - 2 ? label : ""}</span>
										))}
									</div>
									<div className={styles.grid}>
										{columns.map((col, i) => (
											<div key={i} className={styles.column}>
												{col.map(({ day: d, t }) =>
													d > today ? (
														<span key={d} className={styles.cell} data-level="future" />
													) : (
														<button
															key={d}
															className={styles.cell}
															data-level={level(t)}
															data-selected={day === d ? "" : undefined}
															title={dayTitle(d, t)}
															onClick={() => setDay(day === d ? null : d)}
														/>
													)
												)}
											</div>
										))}
									</div>
								</div>
							</div>
							<div className={styles.legend}>
								<span>Less</span>
								{[0, 1, 2, 3, 4].map((l) => (
									<span key={l} className={styles.cell} data-level={l} />
								))}
								<span>More</span>
							</div>
						</section>

						<section className={styles.card}>
							<div className={styles.tableHead}>
								<span>Activity</span>
								<span>Total</span>
								<span>Active</span>
								<span>Breaks</span>
								<span>Sleeps</span>
							</div>
							{activityList.length === 0 ? (
								<p className={styles.empty}>
									{day === null
										? "Nothing yet. Every script you run from now on is counted here."
										: "Nothing ran on this day."}
								</p>
							) : (
								activityList.map((a) => {
									const cat = CATEGORIES[a.skill]
									return (
										<div key={a.title + a.skill} className={styles.tableRow}>
											<span className={styles.activity}>
												<span className={styles.rowIcon}>{cat && <img src={cat.icon} alt="" />}</span>
												<span className={frame.truncate}>{a.title}</span>
												<span className={styles.runs}>
													{a.t.runs} run{a.t.runs === 1 ? "" : "s"}
												</span>
											</span>
											<span>{formatHours(a.t.total)}</span>
											<span className={styles.strong}>{formatHours(active(a.t))}</span>
											<span>{formatHours(a.t.breaks)}</span>
											<span>{formatHours(a.t.sleeps)}</span>
										</div>
									)
								})
							)}
						</section>

						{dayRuns.length > 0 && (
							<section className={styles.card}>
								<div className={styles.tableHead}>
									<span>Runs</span>
									<span>Total</span>
									<span>Active</span>
									<span>Breaks</span>
									<span>Sleeps</span>
								</div>
								{dayRuns.map(({ r, t }) => {
									const cat = CATEGORIES[r.skill]
									return (
										<div key={`${r.session.start}-${r.session.script}`} className={styles.tableRow}>
											<span className={styles.activity}>
												<span className={styles.rowIcon}>{cat && <img src={cat.icon} alt="" />}</span>
												<span className={frame.truncate}>{r.title}</span>
												<span className={styles.runs}>
													{clock(r.session.start, from)}–
													{stats.isLive(r.session) ? "now" : clock(r.session.end, from)}
													{r.account ? ` · ${label(r.account)}` : ""}
												</span>
											</span>
											<span>{formatHours(t.total)}</span>
											<span className={styles.strong}>{formatHours(active(t))}</span>
											<span>{formatHours(t.breaks)}</span>
											<span>{formatHours(t.sleeps)}</span>
										</div>
									)
								})}
							</section>
						)}
					</div>
				</div>
			</main>
		</>
	)
}

function Tile({ label, value, sub, accent }: { label: string; value: string; sub: string; accent?: boolean }) {
	return (
		<div className={styles.tile} data-accent={accent ? "" : undefined}>
			<span className={styles.tileLabel}>{label}</span>
			<span className={styles.tileValue}>{value}</span>
			<span className={styles.tileSub}>{sub}</span>
		</div>
	)
}

function longDate(day: number) {
	return new Date(day).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
}

// Time of day; with the date when it falls on another day than the one shown.
function clock(t: number, day: number) {
	const d = new Date(t)
	const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
	return startOfDay(t) === day ? time : `${d.getDate()} ${MONTHS[d.getMonth()]} ${time}`
}

function percent(part: number, whole: number) {
	return whole > 0 ? `${Math.round((part / whole) * 100)}% of total` : "—"
}

function level(t?: Totals) {
	const h = (t?.total ?? 0) / 3_600_000
	if (h <= 0) return 0
	if (h < 1) return 1
	if (h < 3) return 2
	if (h < 6) return 3
	return 4
}

function dayTitle(day: number, t?: Totals) {
	const date = new Date(day).toLocaleDateString("en-GB", {
		weekday: "short",
		day: "numeric",
		month: "short",
		year: "numeric"
	})
	if (!t || t.total <= 0) return `${date} · nothing ran`
	return `${date} · ${formatHours(t.total)} (${formatHours(active(t))} active, ${formatHours(t.breaks)} breaks, ${formatHours(t.sleeps)} sleeps)`
}

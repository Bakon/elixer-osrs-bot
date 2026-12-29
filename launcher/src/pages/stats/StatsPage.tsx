import { Fragment, useMemo, useState, type ReactNode } from "react"
import { ChevronLeft, ChevronRight, User, X } from "lucide-react"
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
// Runs listed over the whole year before "Show all"
const RUN_LIMIT = 20
// Days History shows at a time
const HISTORY_DAYS = 14

interface Totals {
	total: number
	breaks: number
	sleeps: number
	runs: number
	xp: number
	hasXp: boolean // whether any run in it counted XP (older runs didn't)
}

const emptyTotals = (): Totals => ({ total: 0, breaks: 0, sleeps: 0, runs: 0, xp: 0, hasXp: false })

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 })

function formatXp(t: Totals) {
	return t.hasXp ? compact.format(Math.round(t.xp)) : "—"
}

// XP per hour of active time.
function xpRate(t: Totals) {
	const hours = active(t) / 3_600_000
	return t.hasXp && hours > 0 ? `${compact.format(Math.round(t.xp / hours))} / active hour` : "—"
}

// Runs from before the launcher counted XP have none.
function xpSub(t: Totals) {
	if (t.hasXp) return xpRate(t)
	return t.runs > 0 ? "Not counted" : "—"
}

// Shorter than this shows as 0m: drawn and shown as nothing.
const NOTHING_MS = 30_000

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

// Adds the part of a session that falls inside [from, to), splitting breaks,
// sleeps and XP in proportion.
function addSpan(t: Totals, s: Session, from: number, to: number) {
	const start = Math.max(s.start, from)
	const end = Math.min(s.end, to)
	if (end <= start) return
	const share = s.end > s.start ? (end - start) / (s.end - s.start) : 0
	t.total += end - start
	t.breaks += s.breakMs * share
	t.sleeps += s.sleepMs * share
	if (s.xp !== undefined) {
		t.xp += s.xp * share
		t.hasXp = true
	}
}

// Character names stay hidden until asked for, so a screenshot doesn't show
// them: off each time the launcher starts, kept while it runs.
let namesShown = false

interface Row {
	session: Session
	title: string
	skill: string
	account: string | null
}

// One account's share of a day or period, and the skills it trained.
interface Slice {
	t: Totals
	skills: Set<string>
}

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
	const [activity, setActivity] = useState<string | null>(null)
	const [allRuns, setAllRuns] = useState(false)
	const [view, setView] = useState<"overview" | "history">("overview")
	const [hover, setHover] = useState<{ day: number; rect: DOMRect } | null>(null)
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
			stats.sessions.map((s): Row => {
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
		t.runs++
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
	// A clicked activity narrows everything but the activity table itself; it
	// lets go once the skill or account picked no longer has it.
	const act = activity && filtered.some((r) => r.session.script === activity) ? activity : null
	const picked = act ? filtered.filter((r) => r.session.script === act) : filtered

	const days = new Map<number, Totals>()
	const dayAccounts = new Map<number, Map<string, Slice>>()
	for (const r of picked) {
		for (let d = startOfDay(Math.max(r.session.start, firstDay)); d < r.session.end; d = nextDay(d)) {
			const t = days.get(d) ?? emptyTotals()
			addSpan(t, r.session, d, nextDay(d))
			days.set(d, t)
			if (!r.account) continue
			const byAccount = dayAccounts.get(d) ?? new Map<string, Slice>()
			const a = byAccount.get(r.account) ?? { t: emptyTotals(), skills: new Set<string>() }
			addSpan(a.t, r.session, d, nextDay(d))
			a.skills.add(r.skill)
			byAccount.set(r.account, a)
			dayAccounts.set(d, byAccount)
		}
	}

	// A clicked day narrows the tiles and tables down to that day.
	const from = day ?? firstDay
	const to = day === null ? rangeEnd : nextDay(day)
	const inView = (r: Row) => r.session.end > from && r.session.start < to
	const shown = picked.filter(inView)

	const totals = emptyTotals()
	for (const r of shown) {
		addSpan(totals, r.session, from, to)
		totals.runs++
	}

	const activities = new Map<string, { key: string; title: string; skill: string; t: Totals }>()
	for (const r of filtered) {
		if (!inView(r) && r.session.script !== act) continue
		const a = activities.get(r.session.script) ?? { key: r.session.script, title: r.title, skill: r.skill, t: emptyTotals() }
		if (inView(r)) {
			addSpan(a.t, r.session, from, to)
			a.t.runs++
		}
		activities.set(r.session.script, a)
	}
	// The picked one stays listed on a day it didn't run, so it can be let go.
	const activityList = [...activities.values()]
		.filter((a) => a.t.runs > 0 || a.key === act)
		.sort((a, b) => b.t.total - a.t.total)

	// Every account in view with what it trained; the picked one stays listed
	// so it can be let go.
	const accountRows = new Map<string, Slice & { key: string }>()
	for (const r of inRange) {
		if (!r.account || (skill && r.skill !== skill) || (act && r.session.script !== act)) continue
		if (!inView(r) && r.account !== account) continue
		const a = accountRows.get(r.account) ?? { key: r.account, t: emptyTotals(), skills: new Set<string>() }
		if (inView(r)) {
			addSpan(a.t, r.session, from, to)
			a.t.runs++
			a.skills.add(r.skill)
		}
		accountRows.set(r.account, a)
	}
	const accountTable = [...accountRows.values()].sort((a, b) => b.t.total - a.t.total)

	// A clicked activity lists its runs: in order on a day, latest first over the year.
	const runs = [...shown]
		.sort((a, b) => (day === null ? b.session.start - a.session.start : a.session.start - b.session.start))
		.map((r) => {
			const t = emptyTotals()
			addSpan(t, r.session, from, to)
			return { r, t }
		})
	const listedRuns = day === null && !allRuns ? runs.slice(0, RUN_LIMIT) : runs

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
	const runDays = [...days.entries()]
		.filter(([, t]) => t.total > 0)
		.map(([d]) => d)
		.sort((a, b) => a - b)
	const dayBefore = day === null ? undefined : runDays.filter((d) => d < day).pop()
	const dayAfter = day === null ? undefined : runDays.find((d) => d > day)
	// History goes back all the way, with the skill and account picked.
	const history = resolved.filter((r) => (!skill || r.skill === skill) && (!account || r.account === account))
	const historyScope = (skill ? (CATEGORIES[skill]?.name ?? "Other") : "All skills") + (account ? ` · ${label(account)}` : "")

	const what = act ? activities.get(act)!.title : skill ? (CATEGORIES[skill]?.name ?? "Other") : "All skills"
	const scope = what + (account ? ` · ${label(account)}` : "")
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
				<div className={styles.scroll} onScroll={() => setHover(null)}>
					<div className={styles.page}>
						<div className={styles.views}>
							{(["overview", "history"] as const).map((v) => (
								<button key={v} className={styles.view} data-active={view === v ? "" : undefined} onClick={() => setView(v)}>
									{v === "overview" ? "Overview" : "History"}
								</button>
							))}
						</div>

						{view === "history" ? (
							<>
								<header className={styles.head}>
									<h2 className={styles.title}>{historyScope}</h2>
									<p className={styles.note}>Every run, latest first. Click a day to see it in the overview.</p>
								</header>
								<History
									rows={history}
									label={label}
									onDay={(d) => {
										setDay(d)
										setView("overview")
									}}
								/>
							</>
						) : (
						<>
						<header className={styles.head}>
							{day !== null && (
								<button className={styles.back} onClick={() => setDay(null)}>
									<ChevronLeft size={14} />
									Last 12 months
								</button>
							)}
							<div className={styles.titleRow}>
								<h2 className={styles.title}>{day === null ? scope : longDate(day)}</h2>
								{day !== null && (
									<span className={styles.dayNav}>
										<button
											className={styles.dayStep}
											disabled={dayBefore === undefined}
											title="Previous day with runs"
											onClick={() => dayBefore !== undefined && setDay(dayBefore)}
										>
											<ChevronLeft size={16} />
										</button>
										<button
											className={styles.dayStep}
											disabled={dayAfter === undefined}
											title="Next day with runs"
											onClick={() => dayAfter !== undefined && setDay(dayAfter)}
										>
											<ChevronRight size={16} />
										</button>
									</span>
								)}
							</div>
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
							<Tile label="XP gained" value={formatXp(totals)} sub={xpSub(totals)} zero={!totals.hasXp} />
							<Tile
								label="Total"
								value={formatHours(totals.total)}
								sub={`${totals.runs} run${totals.runs === 1 ? "" : "s"}`}
								zero={totals.total < NOTHING_MS}
							>
								<Mix t={totals} />
							</Tile>
							<Tile
								label="Active"
								swatch="active"
								value={formatHours(active(totals))}
								sub={
									day === null
										? `${activeDays} day${activeDays === 1 ? "" : "s"}`
										: percent(active(totals), totals.total)
								}
								zero={active(totals) < NOTHING_MS}
								accent
							/>
							<Tile
								label="Breaks"
								swatch="break"
								value={formatHours(totals.breaks)}
								sub={percent(totals.breaks, totals.total)}
								zero={totals.breaks < NOTHING_MS}
							/>
							<Tile
								label="Sleeps"
								swatch="sleep"
								value={formatHours(totals.sleeps)}
								sub={percent(totals.sleeps, totals.total)}
								zero={totals.sleeps < NOTHING_MS}
							/>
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
															aria-label={dayTitle(d, t)}
															onMouseEnter={(e) => setHover({ day: d, rect: e.currentTarget.getBoundingClientRect() })}
															onMouseLeave={() => setHover(null)}
															onClick={() => setDay(day === d ? null : d)}
														/>
													)
												)}
											</div>
										))}
									</div>
								</div>
							</div>
							{hover && (
								<DayCard
									day={hover.day}
									rect={hover.rect}
									t={days.get(hover.day)}
									accounts={dayAccounts.get(hover.day)}
									label={label}
								/>
							)}
							<div className={styles.legend}>
								<span>Less</span>
								{[0, 1, 2, 3, 4].map((l) => (
									<span key={l} className={styles.cell} data-level={l} />
								))}
								<span>More</span>
							</div>
						</section>

						{day !== null && shown.length > 0 && (
							<Timeline rows={shown} from={from} to={to} label={label} />
						)}

						{accountTable.length > 0 && (
							<section className={styles.card}>
								<div className={styles.tableHead}>
									<span>Accounts</span>
									<span>XP</span>
									<span>Total</span>
									<span>Active</span>
									<span>Breaks</span>
									<span>Sleeps</span>
								</div>
								{accountTable.map((a) => (
									<button
										key={a.key}
										className={`${styles.tableRow} ${styles.pick}`}
										data-selected={account === a.key ? "" : undefined}
										title={account === a.key ? "Show every account again" : "Show only this account"}
										onClick={() => setAccount(account === a.key ? null : a.key)}
									>
										<span className={styles.activity}>
											<span className={styles.rowIcon}>
												<User size={14} />
											</span>
											<span className={frame.truncate}>{label(a.key)}</span>
											<SkillIcons skills={a.skills} />
											<span className={styles.runs}>
												{a.t.runs} run{a.t.runs === 1 ? "" : "s"}
											</span>
										</span>
										<span>{formatXp(a.t)}</span>
										<span>{formatHours(a.t.total)}</span>
										<span className={styles.strong}>{formatHours(active(a.t))}</span>
										<span>{formatHours(a.t.breaks)}</span>
										<span>{formatHours(a.t.sleeps)}</span>
									</button>
								))}
							</section>
						)}

						<section className={styles.card}>
							<div className={styles.tableHead}>
								<span>Activity</span>
								<span>XP</span>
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
										<button
											key={a.key}
											className={`${styles.tableRow} ${styles.pick}`}
											data-selected={act === a.key ? "" : undefined}
											title={act === a.key ? "Show every activity again" : "Show only this activity"}
											onClick={() => {
											setActivity(act === a.key ? null : a.key)
											setAllRuns(false)
										}}
										>
											<span className={styles.activity}>
												<span className={styles.rowIcon}>{cat && <img src={cat.icon} alt="" />}</span>
												<span className={frame.truncate}>{a.title}</span>
												<span className={styles.runs}>
													{a.t.runs} run{a.t.runs === 1 ? "" : "s"}
												</span>
											</span>
											<span>{formatXp(a.t)}</span>
											<span>{formatHours(a.t.total)}</span>
											<span className={styles.strong}>{formatHours(active(a.t))}</span>
											<span>{formatHours(a.t.breaks)}</span>
											<span>{formatHours(a.t.sleeps)}</span>
										</button>
									)
								})
							)}
						</section>


						{act && runs.length > 0 && (
							<section className={styles.card}>
								<div className={styles.tableHead}>
									<span>Runs</span>
									<span>XP</span>
									<span>Total</span>
									<span>Active</span>
									<span>Breaks</span>
									<span>Sleeps</span>
								</div>
								{listedRuns.map(({ r, t }) => {
									const cat = CATEGORIES[r.skill]
									return (
										<div key={`${r.session.start}-${r.session.script}`} className={styles.tableRow}>
											<span className={styles.activity}>
												<span className={styles.rowIcon}>{cat && <img src={cat.icon} alt="" />}</span>
												<span className={frame.truncate}>{r.title}</span>
												<span className={styles.runs}>
													{runSpan(r.session, day)}
													{r.account ? ` · ${label(r.account)}` : ""}
												</span>
											</span>
											<span>{formatXp(t)}</span>
											<span>{formatHours(t.total)}</span>
											<span className={styles.strong}>{formatHours(active(t))}</span>
											<span>{formatHours(t.breaks)}</span>
											<span>{formatHours(t.sleeps)}</span>
										</div>
									)
								})}
								{listedRuns.length < runs.length && (
									<button className={styles.more} onClick={() => setAllRuns(true)}>
										Show all {runs.length} runs
									</button>
								)}
							</section>
						)}
						</>
						)}
					</div>
				</div>
			</main>
		</>
	)
}

type Kind = "active" | "break" | "sleep"

// The look of active time, a break or a sleep, as in the timeline's bars: the
// tiles carry it, so they are the timeline's legend too.
function Swatch({ kind }: { kind: Kind }) {
	return <i className={styles.swatch}>{kind !== "active" && <i className={styles.pause} data-kind={kind} />}</i>
}

function Tile({
	label,
	value,
	sub,
	swatch,
	zero,
	accent,
	children
}: {
	label: string
	value: string
	sub: string
	swatch?: Kind
	zero?: boolean
	accent?: boolean
	children?: ReactNode
}) {
	return (
		<div className={styles.tile} data-accent={accent ? "" : undefined} data-zero={zero ? "" : undefined}>
			<span className={styles.tileLabel}>
				{swatch && <Swatch kind={swatch} />}
				{label}
			</span>
			<span className={styles.tileValue}>{value}</span>
			{children}
			<span className={styles.tileSub}>{sub}</span>
		</div>
	)
}

// The total split into active time, breaks and sleeps.
function Mix({ t }: { t: Totals }) {
	const parts = [
		{ kind: "active" as const, name: "active", ms: active(t) },
		{ kind: "break" as const, name: "breaks", ms: t.breaks },
		{ kind: "sleep" as const, name: "sleeps", ms: t.sleeps }
	].filter((p) => p.ms >= NOTHING_MS)
	const text = parts.map((p) => `${formatHours(p.ms)} ${p.name} (${Math.round((p.ms / t.total) * 100)}%)`).join(", ")
	return (
		<span className={styles.mix} role="img" aria-label={text} title={text}>
			{parts.map((p) => (
				<span key={p.kind} className={styles.part} style={{ flexGrow: p.ms }}>
					{p.kind !== "active" && <i className={styles.pause} data-kind={p.kind} />}
				</span>
			))}
		</span>
	)
}

function longDate(day: number) {
	return new Date(day).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
}

// Time of day; with the date when it falls on another day than the one shown.
function clock(t: number, day: number | null) {
	const d = new Date(t)
	const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
	return startOfDay(t) === day ? time : `${d.getDate()} ${MONTHS[d.getMonth()]} ${time}`
}

// When a run ran: on a day just the times, over the year with its date.
function runSpan(s: Session, day: number | null) {
	const end = stats.isLive(s) ? "now" : clock(s.end, day ?? startOfDay(s.start))
	return `${clock(s.start, day)}–${end}`
}

// Every run there is, latest first, under the day it started.
function History({ rows, label, onDay }: { rows: Row[]; label: (key: string) => string; onDay: (day: number) => void }) {
	const [shownDays, setShownDays] = useState(HISTORY_DAYS)
	const days = new Map<number, Row[]>()
	for (const r of [...rows].sort((a, b) => b.session.start - a.session.start)) {
		const d = startOfDay(r.session.start)
		days.set(d, [...(days.get(d) ?? []), r])
	}
	const list = [...days.entries()]

	if (list.length === 0)
		return (
			<section className={styles.card}>
				<p className={styles.empty}>Nothing yet. Every script you run from now on is counted here.</p>
			</section>
		)

	return (
		<section className={styles.card}>
			<div className={styles.tableHead}>
				<span>Run</span>
				<span>XP</span>
				<span>Total</span>
				<span>Active</span>
				<span>Breaks</span>
				<span>Sleeps</span>
			</div>
			{list.slice(0, shownDays).map(([d, runs]) => {
				const sum = emptyTotals()
				const lines = runs.map((r) => {
					const t = emptyTotals()
					addSpan(t, r.session, r.session.start, r.session.end)
					addSpan(sum, r.session, r.session.start, r.session.end)
					return { r, t }
				})
				return (
					<Fragment key={d}>
						<button
							className={`${styles.tableRow} ${styles.pick} ${styles.dayHead}`}
							title="Show this day"
							onClick={() => onDay(d)}
						>
							<span className={styles.activity}>{longDate(d)}</span>
							<span>{formatXp(sum)}</span>
							<span>{formatHours(sum.total)}</span>
							<span className={styles.strong}>{formatHours(active(sum))}</span>
							<span>{formatHours(sum.breaks)}</span>
							<span>{formatHours(sum.sleeps)}</span>
						</button>
						{lines.map(({ r, t }) => {
							const cat = CATEGORIES[r.skill]
							return (
								<div key={`${r.session.start}-${r.session.script}`} className={styles.tableRow}>
									<span className={styles.activity}>
										<span className={styles.rowIcon}>{cat && <img src={cat.icon} alt="" />}</span>
										<span className={frame.truncate}>{r.title}</span>
										<span className={styles.runs}>
											{runSpan(r.session, d)}
											{r.account ? ` · ${label(r.account)}` : ""}
										</span>
									</span>
									<span>{formatXp(t)}</span>
									<span>{formatHours(t.total)}</span>
									<span className={styles.strong}>{formatHours(active(t))}</span>
									<span>{formatHours(t.breaks)}</span>
									<span>{formatHours(t.sleeps)}</span>
								</div>
							)
						})}
					</Fragment>
				)
			})}
			{shownDays < list.length && (
				<button className={styles.more} onClick={() => setShownDays((n) => n + HISTORY_DAYS)}>
					Show older days
				</button>
			)}
		</section>
	)
}

// A row per activity (and account, when more than one ran), each run a bar
// over the day's 24 hours with its breaks and sleeps in it.
function Timeline({ rows, from, to, label }: { rows: Row[]; from: number; to: number; label: (key: string) => string }) {
	const lanes = new Map<string, Row[]>()
	for (const r of [...rows].sort((a, b) => a.session.start - b.session.start)) {
		const key = `${r.session.script}|${r.account ?? ""}`
		lanes.set(key, [...(lanes.get(key) ?? []), r])
	}
	const severalAccounts = new Set(rows.map((r) => r.account)).size > 1
	const x = (t: number) => ((Math.min(Math.max(t, from), to) - from) / (to - from)) * 100
	const ticks = [0, 3, 6, 9, 12, 15, 18, 21, 24].map((h) => {
		const d = new Date(from)
		d.setHours(h, 0, 0, 0)
		return { h, at: x(d.getTime()) }
	})
	const now = Date.now()
	const nowAt = now > from && now < to ? x(now) : null

	return (
		<section className={styles.card}>
			<div className={styles.timelineHead}>
				<span>Timeline</span>
				<div className={styles.axis}>
					{ticks.map(({ h, at }) => (
						<span key={h} style={{ left: `${at}%` }}>
							{String(h).padStart(2, "0")}:00
						</span>
					))}
				</div>
			</div>
			{[...lanes.entries()].map(([key, lane]) => {
				const first = lane[0]
				const cat = CATEGORIES[first.skill]
				return (
					<div key={key} className={styles.lane}>
						<span className={styles.laneLabel}>
							<span className={styles.rowIcon}>{cat && <img src={cat.icon} alt="" />}</span>
							<span className={frame.truncate}>
								{first.title}
								{severalAccounts && first.account ? ` · ${label(first.account)}` : ""}
							</span>
						</span>
						<div className={styles.track}>
							{nowAt !== null && <span className={styles.now} style={{ left: `${nowAt}%` }} />}
							{lane.map((r) => {
								const s = r.session
								const start = Math.max(s.start, from)
								const end = Math.min(s.end, to)
								const t = emptyTotals()
								addSpan(t, s, from, to)
								return (
									<span
										key={s.start}
										className={styles.bar}
										style={{ left: `${x(start)}%`, width: `${x(end) - x(start)}%` }}
										title={`${r.title} · ${runSpan(s, from)} · ${formatHours(t.total)} (${formatHours(active(t))} active, ${formatHours(t.breaks)} breaks, ${formatHours(t.sleeps)} sleeps)${t.hasXp ? ` · ${formatXp(t)} XP` : ""}`}
									>
										{s.pauses?.map((p) => {
											const ps = Math.max(p.start, start)
											const pe = Math.min(p.end, end)
											if (pe <= ps) return null
											return (
												<span
													key={p.start}
													className={styles.pause}
													data-kind={p.kind}
													style={{
														left: `${((ps - start) / (end - start)) * 100}%`,
														width: `${((pe - ps) / (end - start)) * 100}%`
													}}
												/>
											)
										})}
									</span>
								)
							})}
						</div>
					</div>
				)
			})}
		</section>
	)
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

function shortDate(day: number) {
	return new Date(day).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })
}

// The skills an account trained, as their icons.
function SkillIcons({ skills }: { skills: Set<string> }) {
	return (
		<span className={styles.skillIcons}>
			{[...skills].map((k) => {
				const cat = CATEGORIES[k]
				return cat ? <img key={k} src={cat.icon} alt={cat.name} title={cat.name} /> : null
			})}
		</span>
	)
}

// A heatmap day on hover: its time and XP, and per account what it did.
function DayCard({
	day,
	rect,
	t,
	accounts,
	label
}: {
	day: number
	rect: DOMRect
	t?: Totals
	accounts?: Map<string, Slice>
	label: (key: string) => string
}) {
	const below = rect.top < 200
	const left = Math.min(Math.max(rect.left + rect.width / 2, 150), window.innerWidth - 150)
	const list = [...(accounts?.entries() ?? [])].sort((a, b) => b[1].t.total - a[1].t.total)
	return (
		<div
			className={styles.dayCard}
			data-below={below ? "" : undefined}
			style={{ left, top: below ? rect.bottom + 8 : rect.top - 8 }}
			role="tooltip"
		>
			<span className={styles.dayCardDate}>{shortDate(day)}</span>
			{!t || t.total <= 0 ? (
				<span className={styles.dayCardSum}>Nothing ran</span>
			) : (
				<>
					<span className={styles.dayCardSum}>
						{t.hasXp ? `${formatXp(t)} XP · ` : ""}
						{formatHours(t.total)} · {formatHours(active(t))} active
					</span>
					{list.map(([key, a]) => (
						<span key={key} className={styles.dayCardRow}>
							<User size={12} />
							<span className={frame.truncate}>{label(key)}</span>
							<SkillIcons skills={a.skills} />
							<span className={styles.dayCardNum}>{a.t.hasXp ? `${formatXp(a.t)} XP` : ""}</span>
							<span className={styles.dayCardNum}>{formatHours(a.t.total)}</span>
						</span>
					))}
				</>
			)}
		</div>
	)
}

function dayTitle(day: number, t?: Totals) {
	const date = shortDate(day)
	if (!t || t.total <= 0) return `${date} · nothing ran`
	return `${date} · ${formatHours(t.total)} (${formatHours(active(t))} active, ${formatHours(t.breaks)} breaks, ${formatHours(t.sleeps)} sleeps)${t.hasXp ? ` · ${formatXp(t)} XP` : ""}`
}

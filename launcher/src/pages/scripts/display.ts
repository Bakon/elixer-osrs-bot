// Title/category honor the user's local overrides; fall back to the
// filename-derived title and the inferred skill category.
import { categorize, categorySkills, CATEGORIES, type Category } from "../../lib/categories"
import { library } from "../../lib/library"
import type { ScriptEx } from "../../lib/types/collection"

// Default titles come from the filename. If it starts with the script's
// username, strip that so everything reads as an Elixer script.
export function defaultTitle(s: ScriptEx): string {
	const author = s.protected.username.trim().toLowerCase()
	const words = s.title.split(" ")
	const first = (words[0] ?? "").toLowerCase()
	if (author && words.length > 1 && (first.startsWith(author) || author.startsWith(first))) {
		return words.slice(1).join(" ")
	}
	return s.title
}

export function displayTitle(s: ScriptEx): string {
	return library.override(s.id).title ?? defaultTitle(s)
}

export function displayCategory(s: ScriptEx): Category {
	const ov = library.override(s.id).category
	return (ov && CATEGORIES[ov]) || categorize(s.title, s.url)
}

// The skills a script is listed under: its category's, plus any more from
// the library, for a script that trains several (farm and birdhouse runs).
export function displaySkills(s: ScriptEx): string[] {
	const more = library.override(s.id).also ?? []
	return [...new Set([...categorySkills(displayCategory(s).key), ...more])]
}

function listGroup(categoryKey: string) {
	if (categoryKey === "misc") return 2
	if (categoryKey === "minigame" || categoryKey === "questing") return 1
	return 0
}

// The All list's order: skilling and combat first, then minigames and quests,
// then misc; by name within each.
export function compareScripts(a: ScriptEx, b: ScriptEx) {
	return (
		listGroup(displayCategory(a).key) - listGroup(displayCategory(b).key) ||
		displayTitle(a).localeCompare(displayTitle(b))
	)
}

// Every script id in the All list's order.
export function scriptOrder(scripts: ScriptEx[]): string[] {
	return [...scripts].sort(compareScripts).map((s) => s.id)
}

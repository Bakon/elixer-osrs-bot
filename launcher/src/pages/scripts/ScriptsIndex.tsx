import { Navigate } from "react-router-dom"
import { library } from "../../lib/library"
import { isUtility } from "../../lib/scripts"
import { useAppData } from "../../AppData"
import { displayTitle } from "./display"

// Open the script you last had open; otherwise the first one alphabetically.
// osrs-bot: an empty local Scripts folder is a valid state — show the
// (empty) list instead of redirecting into a nonexistent script.
export function ScriptsIndex() {
	const { scripts } = useAppData()

	const visible = scripts.filter(
		(s) => !isUtility(s) && !library.isHidden(s.id) && library.isAvailable(s.id)
	)
	const byTitle = [...visible].sort((a, b) => displayTitle(a).localeCompare(displayTitle(b)))

	const target =
		visible.find((s) => s.id === library.lastViewed) ??
		byTitle[0] ??
		scripts.find((s) => library.isAvailable(s.id))

	if (!target) return null
	return <Navigate to={`/scripts/${target.id}`} replace />
}

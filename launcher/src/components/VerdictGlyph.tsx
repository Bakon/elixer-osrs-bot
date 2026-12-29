import type { ScriptVerdict } from "../lib/library"

const COLORS = { works: "var(--ok)", partial: "var(--warn)", broken: "var(--bad)", untested: "var(--text-4)" }
export const VERDICT_LABELS = {
	works: "Recently used, the script works",
	partial: "The script runs, but part of it doesn't work",
	broken: "The script does not run properly",
	untested: "Not used recently, and the script has been updated since then"
}

// Tick in a ring = works, ! = partly broken, cross = broken, dashed ring = not tested yet.
export function VerdictGlyph({ verdict, size = 12 }: { verdict?: ScriptVerdict; size?: number }) {
	const kind = verdict && verdict in COLORS ? verdict : "untested"
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 12 12"
			style={{ color: COLORS[kind], flex: "none" }}
			aria-label={VERDICT_LABELS[kind]}
		>
			<title>{VERDICT_LABELS[kind]}</title>
			{kind === "untested" ? (
				<circle
					cx="6"
					cy="6"
					r="4.9"
					fill="none"
					stroke="currentColor"
					strokeWidth="1.2"
					strokeDasharray="2.05 1.8"
				/>
			) : (
				<>
					<circle
						cx="6"
						cy="6"
						r="5.2"
						fill="currentColor"
						fillOpacity="0.16"
						stroke="currentColor"
						strokeWidth="1.1"
					/>
					<path
						d={
							kind === "works"
								? "M3.7 6.1 5.3 7.7 8.4 4.5"
								: kind === "partial"
									? "M6 3.5V6.4M6 8.4v.05"
									: "M4.3 4.3 7.7 7.7M7.7 4.3 4.3 7.7"
						}
						fill="none"
						stroke="currentColor"
						strokeWidth="1.35"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</>
			)}
		</svg>
	)
}

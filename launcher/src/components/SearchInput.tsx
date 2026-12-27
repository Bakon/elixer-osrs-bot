import { useEffect, useRef } from "react"
import { Search, X } from "lucide-react"
import styles from "./SearchInput.module.css"

export interface SearchInputProps {
	value: string
	onChange: (value: string) => void
	placeholder?: string
	/** focus the field when "/" is pressed anywhere outside another input */
	slashFocus?: boolean
}

export function SearchInput({ value, onChange, placeholder, slashFocus }: SearchInputProps) {
	const ref = useRef<HTMLInputElement>(null)

	useEffect(() => {
		if (!slashFocus) return
		function onKey(e: KeyboardEvent) {
			if (e.key !== "/" || e.ctrlKey || e.altKey || e.metaKey) return
			const t = e.target as HTMLElement | null
			if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
			e.preventDefault()
			ref.current?.focus()
			ref.current?.select()
		}
		window.addEventListener("keydown", onKey)
		return () => window.removeEventListener("keydown", onKey)
	}, [slashFocus])

	return (
		<label className={styles.group}>
			<Search size={14} className={styles.icon} />
			<input
				ref={ref}
				type="text"
				className={styles.input}
				placeholder={placeholder}
				value={value}
				spellCheck={false}
				onChange={(e) => onChange(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === "Escape") {
						onChange("")
						ref.current?.blur()
					}
				}}
			/>
			{value && (
				<button
					type="button"
					className={styles.clear}
					title="Clear"
					onClick={() => {
						onChange("")
						ref.current?.focus()
					}}
				>
					<X size={13} />
				</button>
			)}
		</label>
	)
}

import { useEffect, useState, type ChangeEvent } from "react"
import { Navigate, useParams } from "react-router-dom"
import { Ban, Check, EyeOff, Pencil, Star, TriangleAlert, X } from "lucide-react"
import { categorize, CATEGORIES } from "../../lib/categories"
import { defaultTitle, scriptOrder } from "./display"
import { library } from "../../lib/library"
import { useStore } from "../../lib/store"
import { stemOf } from "../../lib/scripts"
import descriptions from "../../lib/script-descriptions.json"
import { useAppData } from "../../AppData"
import { Button } from "../../components/Button"
import { Badge } from "../../components/Badge"
import { Dialog } from "../../components/Dialog"
import { Input, Label, Select, Textarea } from "../../components/Field"
import { Markdown } from "../../components/Markdown"
import { Switch } from "../../components/Switch"
import { VerdictGlyph } from "../../components/VerdictGlyph"
import { RunBar } from "./RunBar"
import frame from "../../shell/Frame.module.css"
import styles from "./ScriptDetail.module.css"

export function ScriptDetail() {
	const { scripts } = useAppData()
	const { slug } = useParams()
	useStore(library)

	// --- edit dialog -------------------------------------------------------
	const [editOpen, setEditOpen] = useState(false)
	const [editTitle, setEditTitle] = useState("")
	const [editCategory, setEditCategory] = useState("")
	const [editDescription, setEditDescription] = useState("")
	const [editImage, setEditImage] = useState("")
	const [authorOpen, setAuthorOpen] = useState(false)
	const [noteDraft, setNoteDraft] = useState("")

	// Remember the open script so the app reopens on it next time.
	useEffect(() => {
		if (slug && scripts.some((s) => s.id === slug)) library.setLastViewed(slug)
	}, [slug, scripts])

	const script = scripts.find((s) => s.id === slug)
	const author = library.author

	// The note being typed follows the open script and what's saved for it.
	const savedNote = (slug && library.verdictNotes[slug]) || ""
	useEffect(() => setNoteDraft(savedNote), [slug, savedNote])

	// E opens Edit details (author only).
	useEffect(() => {
		if (!author || !script) return
		function onKey(e: KeyboardEvent) {
			if (e.key !== "e" || e.ctrlKey || e.altKey || e.metaKey) return
			const t = e.target as HTMLElement | null
			if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
			if (document.querySelector("dialog[open]")) return
			e.preventDefault()
			openEdit()
		}
		window.addEventListener("keydown", onKey)
		return () => window.removeEventListener("keydown", onKey)
	})

	if (!script || !library.isAvailable(script.id)) return <Navigate to="/scripts" replace />

	const override = library.override(script.id)
	const title = override.title ?? defaultTitle(script)
	const category =
		(override.category && CATEGORIES[override.category]) || categorize(script.title, script.url)
	// Description precedence: user's own edit > generated-from-code default.
	const generated = (descriptions as Record<string, string>)[stemOf(script)] ?? ""
	const description = override.description ?? generated
	const image = override.image ?? ""
	const verdict = library.verdicts[script.id]
	const flagged = verdict === "partial" || verdict === "broken"
	const note = flagged ? (library.verdictNotes[script.id] ?? "") : ""
	const favorite = library.isFavorite(script.id)
	const disabled = library.isDisabled(script.id)

	function openEdit() {
		setEditTitle(override.title ?? defaultTitle(script!))
		setEditCategory(override.category ?? category.key)
		// Pre-fill with the generated description so the user edits from it.
		setEditDescription(override.description ?? generated)
		setEditImage(override.image ?? "")
		setEditOpen(true)
	}

	function pickImage(e: ChangeEvent<HTMLInputElement>) {
		const file = e.target.files?.[0]
		if (!file) return
		const reader = new FileReader()
		reader.onload = () => setEditImage(reader.result as string)
		reader.readAsDataURL(file)
	}

	async function saveEdit() {
		await library.setOverride(script!.id, {
			// store only what differs from the defaults
			title: editTitle.trim() === defaultTitle(script!) ? "" : editTitle.trim(),
			category: editCategory === categorize(script!.title, script!.url).key ? "" : editCategory,
			// don't persist an override that just equals the generated default
			description: editDescription.trim() === generated.trim() ? "" : editDescription.trim(),
			image: editImage
		})
		setEditOpen(false)
	}

	return (
		<main className={frame.panel}>
			<header className={styles.head}>
				<div className={styles.tile} data-image={image ? "" : undefined}>
					{image ? (
						<img src={image} alt={title} className={styles.image} />
					) : (
						<img src={category.icon} alt={category.name} className={styles.skillIcon} />
					)}
				</div>

				<div className={styles.titleBlock}>
					<div className={styles.titleRow}>
						<h1 className={styles.title} title={title}>
							{title}
						</h1>
						{verdict === "broken" && (
							<Badge color="error" className={styles.flag} title="This script is known to be broken right now">
								<VerdictGlyph verdict="broken" size={11} />
								Broken
							</Badge>
						)}
						{verdict === "partial" && (
							<Badge color="warning" className={styles.flag} title="The script runs, but part of it doesn't work right now">
								<VerdictGlyph verdict="partial" size={11} />
								Partly broken
							</Badge>
						)}
						{disabled && (
							<Badge color="error" className={styles.flag} title="Disabled for other users">
								<EyeOff size={11} />
								Disabled
							</Badge>
						)}
						<button
							className={styles.fav}
							data-active={favorite ? "" : undefined}
							title={favorite ? "Remove from favorites" : "Add to favorites"}
							onClick={async () => await library.toggleFavorite(script.id, scriptOrder(scripts))}
						>
							<Star size={16} fill={favorite ? "currentColor" : "none"} />
						</button>
						{author && (
							<button
								className={styles.fav}
								data-active={authorOpen ? "" : undefined}
								data-kind="edit"
								title={authorOpen ? "Close author tools" : "Author tools: verdict, disable, edit"}
								onClick={() => setAuthorOpen(!authorOpen)}
							>
								<Pencil size={15} />
							</button>
						)}
						<span className={styles.rev} title="Script version: goes up with every change to this script">
							v{script.protected.revision}
						</span>
					</div>
				</div>

				{script.access && <RunBar script={script} />}
			</header>

			<div className={styles.body}>
				<article className={styles.about}>
					{note && (
						<div className={styles.notice} data-kind={verdict}>
							<VerdictGlyph verdict={verdict} size={14} />
							<p>{note}</p>
						</div>
					)}
					{description ? (
						<Markdown source={description} />
					) : (
						<div className={styles.noDescription}>
							<p>No description yet.</p>
							{author && (
								<>
									<p className={styles.noDescriptionHint}>
										Add your own notes (what it does, setup, requirements) with Edit details.
										Markdown works.
									</p>
									<Button preset="outlined" onClick={openEdit}>
										<Pencil size={14} /> Add a description
									</Button>
								</>
							)}
						</div>
					)}
				</article>

				{author && authorOpen && (
					<aside className={styles.author} aria-label="Author tools">
						<div className={styles.authorHead}>
							<p className={frame.eyebrow}>Author</p>
							<button className={styles.close} title="Close" onClick={() => setAuthorOpen(false)}>
								<X size={14} />
							</button>
						</div>
						<div>
							<p className={styles.fieldLabel}>Verdict</p>
							<div className={styles.seg}>
								<button
									className={styles.segBtn}
									data-on={verdict === "works" ? "works" : undefined}
									title={verdict === "works" ? "Works (click again to clear)" : "Mark as working"}
									onClick={async () => await library.setVerdict(script.id, "works")}
								>
									<Check size={13} /> Works
								</button>
								<button
									className={styles.segBtn}
									data-on={verdict === "partial" ? "partial" : undefined}
									title={
										verdict === "partial"
											? "Partly broken (click again to clear)"
											: "Mark as partly broken: it runs, but part of it doesn't work"
									}
									onClick={async () => await library.setVerdict(script.id, "partial")}
								>
									<TriangleAlert size={13} /> Partly
								</button>
								<button
									className={styles.segBtn}
									data-on={verdict === "broken" ? "broken" : undefined}
									title={verdict === "broken" ? "Broken (click again to clear)" : "Mark as broken"}
									onClick={async () => await library.setVerdict(script.id, "broken")}
								>
									<X size={13} /> Broken
								</button>
							</div>
						</div>
						{flagged && (
							<div>
								<p className={styles.fieldLabel}>What doesn't work</p>
								<Textarea
									rows={3}
									value={noteDraft}
									placeholder="e.g. Overloads aren't drunk"
									onChange={(e) => setNoteDraft(e.target.value)}
									onBlur={() => {
										if (noteDraft.trim() !== note) void library.setVerdictNote(script.id, noteDraft)
									}}
								/>
								<p className={styles.fieldHint}>Shown at the top of the script's page.</p>
							</div>
						)}
						<label
							className={styles.toggleRow}
							title="Hide this script from everyone else's launcher"
						>
							<span className={styles.toggleLabel}>
								<Ban size={14} />
								Disable for others
							</span>
							<Switch
								checked={disabled}
								onChange={async () => await library.toggleDisabled(script.id)}
								aria-label="Disable for others"
							/>
						</label>
						<Button preset="outlined" justify="start" className={styles.editBtn} onClick={openEdit}>
							<Pencil size={14} />
							Edit details
						</Button>
					</aside>
				)}
			</div>

			<Dialog open={editOpen} onClose={() => setEditOpen(false)}>
				<h2 className={styles.dialogTitle}>Edit details</h2>

				<Label text="Name">
					<Input
						value={editTitle}
						placeholder={defaultTitle(script)}
						onChange={(e) => setEditTitle(e.target.value)}
					/>
				</Label>

				<Label text="Skill / category">
					<Select value={editCategory} onChange={(e) => setEditCategory(e.target.value)}>
						{Object.values(CATEGORIES).map((c) => (
							<option key={c.key} value={c.key}>
								{c.name}
							</option>
						))}
					</Select>
				</Label>

				<Label text="Description (markdown: setup, requirements, notes)">
					<Textarea
						className={styles.descriptionEdit}
						value={editDescription}
						onChange={(e) => setEditDescription(e.target.value)}
					/>
				</Label>

				<div>
					<span className={styles.imageLabel}>Image</span>
					<div className={styles.imageRow}>
						{editImage && <img src={editImage} alt="" className={styles.imagePreview} />}
						<input type="file" accept="image/*" onChange={pickImage} className={styles.imagePick} />
						{editImage && (
							<Button preset="tonal" size="sm" onClick={() => setEditImage("")}>
								Remove
							</Button>
						)}
					</div>
				</div>

				<footer className={styles.dialogFooter}>
					<Button
						preset={library.isHidden(script.id) ? "filled" : "tonal"}
						color="surface"
						title="Hide this script from the list (reversible)"
						onClick={async () => {
							await library.toggleHidden(script.id)
							setEditOpen(false)
						}}
					>
						<EyeOff size={14} />
						{library.isHidden(script.id) ? "Unhide" : "Hide"}
					</Button>
					<div className={styles.dialogFooterRight}>
						<Button preset="tonal" onClick={() => setEditOpen(false)}>
							Cancel
						</Button>
						<Button preset="filled" onClick={saveEdit}>
							Save
						</Button>
					</div>
				</footer>
			</Dialog>
		</main>
	)
}

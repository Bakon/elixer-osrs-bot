import { X } from "lucide-react"
import { useStore } from "../lib/store"
import { toasts } from "../lib/toasts"
import styles from "./Toaster.module.css"

export function Toaster() {
	useStore(toasts)
	if (toasts.items.length === 0) return null

	return (
		<div className={styles.stack}>
			{toasts.items.map((toast) => (
				<div
					key={toast.id}
					role={toast.kind === "error" ? "alert" : "status"}
					className={styles.toast}
					data-kind={toast.kind}
					onMouseEnter={() => toasts.hold(toast.id)}
					onMouseLeave={() => toasts.release(toast.id)}
					onClick={toast.kind === "info" ? () => toasts.dismiss(toast.id) : undefined}
				>
					<div className={styles.body}>
						{toast.title && <div className={styles.title}>{toast.title}</div>}
						{toast.text && <div className={styles.text}>{toast.text}</div>}
					</div>
					<button
						className={styles.close}
						onClick={() => toasts.dismiss(toast.id)}
						aria-label="Close"
						title="Close"
					>
						<X size={14} />
					</button>
				</div>
			))}
		</div>
	)
}

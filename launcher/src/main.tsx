import React from "react"
import ReactDOM from "react-dom/client"
import { App } from "./App"
import { Toaster } from "./components/Toaster"
import { toasts } from "./lib/toasts"
import "./theme.css"

// Anything that fails without its own handling shows up as a toast.
window.addEventListener("error", (e) => {
	console.error(e.error ?? e.message)
	toasts.error(String(e.error?.message ?? e.message))
})
window.addEventListener("unhandledrejection", (e) => {
	console.error(e.reason)
	toasts.error(String(e.reason?.message ?? e.reason))
})

// A crash while drawing the app would leave an empty window; show what broke.
class CrashScreen extends React.Component<{ children: React.ReactNode }, { error: unknown }> {
	state: { error: unknown } = { error: null }

	static getDerivedStateFromError(error: unknown) {
		return { error }
	}

	render() {
		const { error } = this.state
		if (error === null) return this.props.children
		return (
			<pre style={{ padding: "1rem", whiteSpace: "pre-wrap" }}>
				{String((error as Error)?.stack ?? error)}
			</pre>
		)
	}
}

// Outside Tauri (a plain browser during development) the UI runs on sample data.
if (import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)) await import("./dev/preview")

ReactDOM.createRoot(document.getElementById("root")!).render(
	<React.StrictMode>
		<CrashScreen>
			<App />
		</CrashScreen>
		<Toaster />
	</React.StrictMode>
)

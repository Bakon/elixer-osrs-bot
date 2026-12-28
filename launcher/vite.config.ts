import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import { realData } from "./dev-data.mjs"

export default defineConfig({
	plugins: [react(), realData],
	publicDir: "static",
	build: {
		outDir: "build",
		target: "esnext"
	},
	// Tauri expects the dev server on a fixed port (see tauri.conf.json devUrl).
	server: {
		port: 1420,
		strictPort: true,
		// A launcher build writes (and locks) files in there.
		watch: { ignored: ["**/src-tauri/**"] }
	},
	clearScreen: false
})

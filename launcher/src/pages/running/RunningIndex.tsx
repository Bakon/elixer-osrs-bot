import { Navigate, useNavigate } from "react-router-dom"
import { SquareTerminal } from "lucide-react"
import { channelManager } from "../../lib/channels"
import { useStore } from "../../lib/store"
import { Button } from "../../components/Button"
import styles from "./RunningIndex.module.css"

export function RunningIndex() {
	useStore(channelManager)
	const navigate = useNavigate()

	if (channelManager.processes.length > 0) {
		return <Navigate to={`/running/${channelManager.processes[0]}`} replace />
	}

	return (
		<div className={styles.empty}>
			<span className={styles.icon}>
				<SquareTerminal size={20} />
			</span>
			<p className={styles.title}>No scripts running</p>
			<p className={styles.text}>Start one from Scripts; its log shows up here while it runs.</p>
			<Button preset="outlined" onClick={() => navigate("/scripts")}>
				Go to Scripts
			</Button>
		</div>
	)
}

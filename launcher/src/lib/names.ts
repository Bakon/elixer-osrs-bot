// Character names stay hidden until asked for, so a screenshot doesn't show
// them: off each time the launcher starts, kept while it runs. One switch for
// every page that can show them.
import { Store } from "./store"

class Names extends Store {
	shown = false

	set(on: boolean) {
		this.shown = on
		this.emit()
	}
}

export const names = new Names()

type Listener<T> = (value: T) => void;

/**
 * A value that can be subscribed to. Used to share plugin state with the React views and status bar.
 *
 * Listeners are called with the new value on every set(). Publish a new object rather than mutating the
 * current one, so React sees the change.
 */
export default class Store<T> {
	private value: T;
	private listeners: Set<Listener<T>> = new Set();

	constructor(value: T) {
		this.value = value;
	}

	get(): T {
		return this.value;
	}

	set(value: T) {
		this.value = value;
		this.listeners.forEach((listener) => listener(value));
	}

	/**
	 * Returns a function that unsubscribes the listener.
	 */
	subscribe(listener: Listener<T>): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}
}

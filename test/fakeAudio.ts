/** The parts of an audio element the player uses. Like in a browser, events arrive after the call. */
export default class FakeAudio extends EventTarget {
	static last: FakeAudio;
	paused = true;
	ended = false;
	loop = false;
	volume = 1;
	currentTime = 0;
	duration = NaN;
	error: { code: number } | null = null;
	/** Files that fail to load */
	static broken = new Set<string>();
	private attributes = new Map<string, string>();
	private events: ReturnType<typeof setTimeout>[] = [];

	constructor() {
		super();
		FakeAudio.last = this;
	}

	get src() {
		return this.attributes.get("src") ?? "";
	}
	set src(src: string) {
		this.attributes.set("src", src);
		this.load();
		if (FakeAudio.broken.has(src)) {
			this.queue("error", () => (this.error = { code: 4 }));
		} else {
			this.queue("durationchange", () => (this.duration = 100));
		}
	}
	getAttribute(name: string) {
		return this.attributes.get(name) ?? null;
	}
	removeAttribute(name: string) {
		this.attributes.delete(name);
	}
	load() {
		this.events.forEach((event) => clearTimeout(event));
		this.events = [];
		this.paused = true;
		this.ended = false;
		this.error = null;
		this.currentTime = 0;
		this.duration = NaN;
	}
	async play() {
		if (this.paused) {
			this.paused = false;
			this.ended = false;
			this.queue("play");
			this.queue("playing");
		}
	}
	pause() {
		if (!this.paused) {
			this.paused = true;
			this.queue("pause");
		}
	}
	/** The song reaches its end */
	finish() {
		this.paused = true;
		this.ended = true;
		this.dispatchEvent(new Event("pause"));
		this.dispatchEvent(new Event("ended"));
	}
	private queue(type: string, change?: () => void) {
		this.events.push(
			setTimeout(() => {
				change?.();
				this.dispatchEvent(new Event(type));
			}, 0)
		);
	}
}

/**
 * How many of the most recently played tracks shuffle avoids repeating.
 */
const RECENT_WINDOW = 10;

/**
 * How many played tracks are remembered for the previous button.
 */
const MAX_HISTORY = 100;

/**
 * Decides which track plays next. Tracks are identified by vault path, so the queue keeps working when the
 * playlist is re-indexed and tracks move around in it.
 *
 * Shuffle works like a bag: every track plays once before any track repeats, and a new round never starts
 * with one of the last few tracks played. Previous and next walk back and forth through what was played.
 */
export default class PlayQueue {
	private history: string[] = [];
	private position = -1;
	/** Tracks that haven't been played yet in this shuffle round */
	private bag: Set<string> = new Set();
	private random: () => number;

	constructor(random: () => number = Math.random) {
		this.random = random;
	}

	/**
	 * Forget the history and start a new shuffle round, for example when switching playlists.
	 */
	reset() {
		this.history = [];
		this.position = -1;
		this.bag.clear();
	}

	/**
	 * The track to start a playlist with: a random one when shuffling, otherwise the first.
	 */
	first(tracks: string[], shuffle: boolean): string | undefined {
		this.reset();
		if (tracks.length === 0) {
			return undefined;
		}
		return shuffle ? this.draw(tracks) : tracks[0];
	}

	next(
		tracks: string[],
		current: string | undefined,
		shuffle: boolean
	): string | undefined {
		if (tracks.length === 0) {
			return undefined;
		}

		if (!shuffle) {
			const index = current === undefined ? -1 : tracks.indexOf(current);
			return tracks[(index + 1) % tracks.length];
		}

		// After going back, next replays what was played before
		while (this.position < this.history.length - 1) {
			this.position++;
			const track = this.history[this.position];
			if (tracks.includes(track)) {
				return track;
			}
		}

		return this.draw(tracks);
	}

	/**
	 * Returns undefined when shuffling and there is nothing earlier in the history.
	 */
	previous(
		tracks: string[],
		current: string | undefined,
		shuffle: boolean
	): string | undefined {
		if (tracks.length === 0) {
			return undefined;
		}

		if (!shuffle) {
			const index = current === undefined ? -1 : tracks.indexOf(current);
			return index <= 0 ? tracks[tracks.length - 1] : tracks[index - 1];
		}

		while (this.position > 0) {
			this.position--;
			const track = this.history[this.position];
			if (tracks.includes(track)) {
				return track;
			}
		}

		return undefined;
	}

	/**
	 * Record a track that started playing because the user picked it.
	 */
	recordPlayed(track: string) {
		// Picking a track replaces anything ahead of the current position, like a browser's history
		this.history = this.history.slice(0, this.position + 1);
		this.history.push(track);
		this.bag.delete(track);

		if (this.history.length > MAX_HISTORY) {
			this.history.shift();
		}
		this.position = this.history.length - 1;
	}

	private draw(tracks: string[]): string {
		const available = new Set(tracks);
		this.bag.forEach((track) => {
			if (!available.has(track)) {
				this.bag.delete(track);
			}
		});
		if (this.bag.size === 0) {
			tracks.forEach((track) => this.bag.add(track));
		}

		const window = Math.min(RECENT_WINDOW, tracks.length - 1);
		const recent = new Set(window > 0 ? this.history.slice(-window) : []);

		let candidates = Array.from(this.bag).filter(
			(track) => !recent.has(track)
		);
		if (candidates.length === 0) {
			// Only recently played tracks are left in this round: play one that wasn't recent instead
			candidates = tracks.filter((track) => !recent.has(track));
		}
		if (candidates.length === 0) {
			candidates = Array.from(this.bag);
		}

		const track = candidates[Math.floor(this.random() * candidates.length)];
		this.recordPlayed(track);
		return track;
	}
}

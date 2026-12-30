import VolumeFader from "src/Player/VolumeFader";

/**
 * One audio element and the fades of its volume. A player uses a second one while it crossfades from one track
 * to the next, like the two decks of a DJ.
 */
export default class Deck {
	readonly audio = new Audio();
	private fader = new VolumeFader(this.audio);
	/** The volume it plays at when it isn't fading out */
	private fullVolume = 1;

	get hasSource(): boolean {
		return this.audio.hasAttribute("src");
	}

	/** Whether it's playing, or about to once the file is loaded */
	get isPlaying(): boolean {
		return !this.audio.paused && !this.audio.error;
	}

	get isFading(): boolean {
		return this.fader.isFading;
	}

	/**
	 * Move to a volume, from whatever it is now. The fade starts once the file is loaded, so that a file that
	 * takes a while to load doesn't start at full volume.
	 * @param getVolume read at every step, so a volume change during the fade is followed
	 * @param duration in milliseconds. 0 sets the volume at once.
	 */
	fadeTo(getVolume: () => number, duration: number) {
		this.fader.fadeTo(
			() => (this.fullVolume = getVolume()),
			duration,
			() =>
				this.audio.paused ||
				this.audio.readyState >= this.audio.HAVE_FUTURE_DATA
		);
	}

	/**
	 * Fade to silence. A track that was still fading in takes only as long as it had come, so that skipping
	 * through many tracks doesn't leave all of them playing.
	 * @returns true when it's silent, false when another fade or release() interrupted it
	 */
	fadeOut(duration: number): Promise<boolean> {
		const level =
			this.fullVolume > 0 ? this.audio.volume / this.fullVolume : 0;
		return this.fader.fadeTo(() => 0, duration * Math.min(level, 1));
	}

	/**
	 * Stop, and drop the file so Chromium frees the decoder and buffered audio.
	 * Setting src to "" doesn't do this: it points the audio element at the page URL instead.
	 */
	release() {
		this.fader.cancel();
		this.audio.pause();
		this.audio.removeAttribute("src");
		this.audio.load();
	}
}

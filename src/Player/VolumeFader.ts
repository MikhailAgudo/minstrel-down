/** How often the volume changes during a fade, in milliseconds */
const FADE_STEP = 25;

/** The part of an audio element a fade needs */
export interface VolumeControl {
	volume: number;
}

function clamp(volume: number): number {
	return Math.min(Math.max(volume, 0), 1);
}

/**
 * How far a fade has come (0 to 1) after a part of its duration.
 *
 * Two sounds that cross over at half their volume together sound quieter than either alone. With these curves,
 * the loudness stays the same: the one that fades out leaves slowly at first, and the one that fades in rises
 * quickly at first ("equal power").
 */
function fadeCurve(progress: number, isRising: boolean): number {
	const rise = (part: number) => Math.sin((part * Math.PI) / 2);
	return isRising ? rise(progress) : 1 - rise(1 - progress);
}

/**
 * Fades an audio element's volume. Starting a new fade, or cancel(), stops the one in progress.
 */
export default class VolumeFader {
	private audio: VolumeControl;
	private timer: ReturnType<typeof setInterval> | null = null;
	private resolveFade: ((completed: boolean) => void) | null = null;

	constructor(audio: VolumeControl) {
		this.audio = audio;
	}

	get isFading(): boolean {
		return this.timer !== null;
	}

	/**
	 * Fades from the current volume to the target.
	 *
	 * @param getTarget read at every step, so a volume change during a fade in is followed
	 * @param duration in milliseconds. 0 or less sets the volume at once.
	 * @param isReady the fade waits at the current volume until this returns true
	 * @returns true when the fade finished, false when another fade or cancel() interrupted it
	 */
	fadeTo(
		getTarget: () => number,
		duration: number,
		isReady: () => boolean = () => true
	): Promise<boolean> {
		this.cancel();

		if (duration <= 0) {
			this.audio.volume = clamp(getTarget());
			return Promise.resolve(true);
		}

		const startVolume = this.audio.volume;
		let startTime = Date.now();

		return new Promise((resolve) => {
			this.resolveFade = resolve;
			this.timer = setInterval(() => {
				if (!isReady()) {
					startTime = Date.now();
					return;
				}
				const progress = Math.min((Date.now() - startTime) / duration, 1);
				const target = clamp(getTarget());
				this.audio.volume = clamp(
					startVolume +
						(target - startVolume) *
							fadeCurve(progress, target > startVolume)
				);
				if (progress >= 1) {
					this.finish(true);
				}
			}, FADE_STEP);
		});
	}

	/**
	 * Stops the fade in progress where it is.
	 */
	cancel() {
		this.finish(false);
	}

	private finish(completed: boolean) {
		if (this.timer !== null) {
			clearInterval(this.timer);
			this.timer = null;
		}
		const resolve = this.resolveFade;
		this.resolveFade = null;
		resolve?.(completed);
	}
}

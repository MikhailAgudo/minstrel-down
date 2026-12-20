import { App, Component, Notice, TFile } from "obsidian";
import type Library from "src/Library/Library";
import PlayQueue from "src/Player/PlayQueue";
import VolumeFader from "src/Player/VolumeFader";
import { PLAYER_STATE } from "src/Types/Enums";
import {
	LocalMusicFile,
	PlaybackTime,
	PlayerStatus,
} from "src/Types/Interfaces";
import Store from "src/Utils/Store";

/**
 * How many tracks in a row may fail to play before the player stops instead of skipping again.
 */
const MAX_CONSECUTIVE_PLAYBACK_ERRORS = 5;

export interface PlayerOptions {
	app: App;
	/** Where the tracks come from */
	library: Library;
	isShuffled: () => boolean;
	/** The volume to play at, 0 to 1 (master or ambience volume, playlist volume and mute combined) */
	getVolume: () => number;
	/** In milliseconds. 0 turns fading off. */
	getFadeDuration: () => number;
	/** Called whenever a different track is loaded */
	onTrackChanged?: () => void;
	/** Loop a playlist of one track without a gap, for ambience loops */
	loopSingleTrack?: boolean;
	/** Added to notices so the user knows which player they're about, for example " (ambience)" */
	noticeSuffix?: string;
}

interface LoadOptions {
	/** Start playing once loaded */
	autoplay: boolean;
	/**
	 * Fade the new track in (when fading is on). Defaults to true. Not wanted when one track simply follows
	 * another at the end of a song.
	 */
	fadeIn?: boolean;
}

/** A track being loaded, possibly waiting for the previous one to fade out */
interface PendingLoad {
	id: number;
	autoplay: boolean;
}

/**
 * Plays a playlist's tracks through one audio element. The plugin has two: the music and the ambience.
 */
export default class Player extends Component {
	/** What's playing and whether it's playing */
	status: Store<PlayerStatus> = new Store<PlayerStatus>({
		playerState: PLAYER_STATE.PAUSED,
	});
	/**
	 * The playback position. Kept apart from `status` because it changes several times a second, and only
	 * the seek bar and time labels need it.
	 */
	playbackTime: Store<PlaybackTime> = new Store<PlaybackTime>({
		currentTime: 0,
	});

	private options: PlayerOptions;
	private audio: HTMLAudioElement;
	private fader: VolumeFader;
	private queue = new PlayQueue();
	private currentPath: string | undefined;
	private consecutiveErrors = 0;
	private loadCount = 0;
	private pendingLoad: PendingLoad | null = null;
	/** Whether the audio is fading out to pause */
	private pausing = false;
	/** Set once the plugin unloads: nothing may start playing after that */
	private unloaded = false;

	constructor(options: PlayerOptions) {
		super();
		this.options = options;
		this.audio = new Audio();
		this.fader = new VolumeFader(this.audio);
	}

	onload() {
		this.audio.volume = this.targetVolume;

		this.registerDomEvent(this.audio, "play", () =>
			this.publishStatus(PLAYER_STATE.PLAYING)
		);
		this.registerDomEvent(this.audio, "pause", () =>
			this.publishStatus(PLAYER_STATE.PAUSED)
		);
		this.registerDomEvent(this.audio, "ended", () =>
			this.loadTrack(this.nextTrackPath(), { autoplay: true, fadeIn: false })
		);
		this.registerDomEvent(this.audio, "playing", () => {
			this.consecutiveErrors = 0;
		});
		this.registerDomEvent(this.audio, "error", () => this.onError());
		this.registerDomEvent(this.audio, "timeupdate", () =>
			this.playbackTime.set({ currentTime: this.audio.currentTime })
		);
		// The tag duration can be missing or wrong, so publish the real one once the file is loaded
		this.registerDomEvent(this.audio, "durationchange", () => {
			this.status.set({ ...this.status.get(), duration: this.duration });
		});
		// A single-track ambience loops; once more tracks are added, it should move on to them instead
		this.register(
			this.options.library.tracks.subscribe(() => this.updateLoop())
		);
	}

	onunload() {
		this.unloaded = true;
		// A track waiting for the previous one to fade out must not start once the fade is cancelled
		this.pendingLoad = null;
		this.loadCount++;
		this.fader.cancel();
		// Release the audio buffers so nothing lingers after the plugin is disabled or reloaded
		this.releaseAudioSource();
	}

	get currentTrackPath(): string | undefined {
		return this.currentPath;
	}

	get currentTrack(): LocalMusicFile | undefined {
		return this.options.library.tracks
			.get()
			.find((track) => track.fullPath === this.currentPath);
	}

	get isPlaying(): boolean {
		return this.status.get().playerState === PLAYER_STATE.PLAYING;
	}

	/** Whether a track is loaded, playing or not */
	get hasTrack(): boolean {
		return this.currentTrack !== undefined;
	}

	/** The real duration of the loaded track, when known */
	get duration(): number | undefined {
		const duration = this.audio.duration;
		return Number.isFinite(duration) ? duration : undefined;
	}

	get currentTime(): number {
		return this.audio.currentTime;
	}

	private get trackPaths(): string[] {
		return this.options.library.tracks.get().map((track) => track.fullPath);
	}

	private get shuffle(): boolean {
		return this.options.isShuffled();
	}

	private get targetVolume(): number {
		return Math.min(Math.max(this.options.getVolume(), 0), 1);
	}

	private get fadeDuration(): number {
		return Math.max(this.options.getFadeDuration(), 0);
	}

	private get noticeSuffix(): string {
		return this.options.noticeSuffix ?? "";
	}

	/**
	 * Start the playlist from its first track, or a random one when shuffling.
	 */
	startPlaylist(autoplay: boolean) {
		this.loadTrack(this.queue.first(this.trackPaths, this.shuffle), {
			autoplay,
		});
	}

	/**
	 * Load the track that was playing in the last session, if it's still in the playlist.
	 */
	restore(trackPath: string | undefined, autoplay: boolean) {
		if (trackPath && this.trackPaths.includes(trackPath)) {
			this.queue.reset();
			this.queue.recordPlayed(trackPath);
			this.loadTrack(trackPath, { autoplay });
		} else {
			this.startPlaylist(autoplay);
		}
	}

	play() {
		if (this.pendingLoad) {
			// A track is loading after the previous one fades out: play it once it's loaded
			this.pendingLoad.autoplay = true;
			this.publishStatus(PLAYER_STATE.PLAYING);
			return;
		}

		if (!this.audio.getAttribute("src")) {
			// Nothing loaded yet, for example after switching folders
			if (this.currentTrack) {
				this.loadTrack(this.currentPath, { autoplay: true });
			} else {
				this.startPlaylist(true);
			}
		} else if (this.audio.error) {
			// The loaded track failed to load while paused
			this.skipUnplayableTrack();
		} else if (this.audio.paused) {
			this.startAudio(true);
		} else if (this.pausing) {
			// Pressed play again while fading out to pause: fade back in
			this.pausing = false;
			this.publishStatus(PLAYER_STATE.PLAYING);
			this.fader.fadeTo(() => this.targetVolume, this.fadeDuration);
		}
	}

	async pause() {
		if (this.pendingLoad) {
			// Load the next track, but don't play it
			this.pendingLoad.autoplay = false;
			this.publishStatus(PLAYER_STATE.PAUSED);
			return;
		}
		if (this.audio.paused || this.pausing) {
			return;
		}

		if (this.fadeDuration > 0) {
			this.pausing = true;
			// Show it as paused right away, so the play button can bring it back during the fade
			this.publishStatus(PLAYER_STATE.PAUSED);
			const faded = await this.fader.fadeTo(() => 0, this.fadeDuration);
			if (!faded || !this.pausing) {
				// Play was pressed, or another track was loaded, during the fade
				return;
			}
			this.pausing = false;
		}

		this.audio.pause();
		this.audio.volume = this.targetVolume;
	}

	togglePlay() {
		if (this.isPlaying) {
			this.pause();
		} else {
			this.play();
		}
	}

	/**
	 * Stop playing and unload the track, for example when the ambience is turned off.
	 */
	async stop() {
		this.pendingLoad = null;
		this.loadCount++;
		if (!this.audio.paused && this.fadeDuration > 0) {
			const id = this.loadCount;
			await this.fader.fadeTo(() => 0, this.fadeDuration);
			if (id !== this.loadCount) {
				// Something else started playing during the fade
				return;
			}
		}
		this.fader.cancel();
		this.pausing = false;
		this.releaseAudioSource();
		this.audio.volume = this.targetVolume;
		this.publishStatus(PLAYER_STATE.PAUSED);
	}

	next() {
		this.loadTrack(this.nextTrackPath(), { autoplay: true });
	}

	previous() {
		const previous = this.queue.previous(
			this.trackPaths,
			this.currentPath,
			this.shuffle
		);
		if (previous === undefined) {
			// Nothing earlier in the shuffle history
			this.next();
			return;
		}
		this.loadTrack(previous, { autoplay: true });
	}

	/**
	 * Play a specific track, for example one picked in the song list.
	 */
	playTrack(trackPath: string) {
		if (!this.trackPaths.includes(trackPath)) {
			return;
		}
		this.queue.recordPlayed(trackPath);
		this.loadTrack(trackPath, { autoplay: true });
	}

	/**
	 * Forget the shuffle history, for example when shuffle is turned on.
	 */
	resetShuffle() {
		this.queue.reset();
		if (this.currentPath) {
			this.queue.recordPlayed(this.currentPath);
		}
	}

	/**
	 * Seek to a fraction (0 to 1) of the current track.
	 * Uses the duration reported by the audio element, falling back to the duration from the file's tags.
	 */
	seekToFraction(fraction: number) {
		const duration = this.duration ?? this.currentTrack?.duration;
		if (!duration) {
			return;
		}
		this.audio.currentTime = Math.min(Math.max(fraction, 0), 1) * duration;
	}

	/**
	 * Apply a change of volume, mute or playlist volume. A fade in progress follows the new volume by itself.
	 */
	updateVolume() {
		if (!this.fader.isFading) {
			this.audio.volume = this.targetVolume;
		}
	}

	private nextTrackPath(): string | undefined {
		return this.queue.next(this.trackPaths, this.currentPath, this.shuffle);
	}

	/**
	 * Load a track (or nothing) into the audio element, and start playing it if asked.
	 * When something is playing, it fades out first, and the new track fades in.
	 */
	private async loadTrack(
		trackPath: string | undefined,
		{ autoplay, fadeIn = true }: LoadOptions
	) {
		if (this.unloaded) {
			return;
		}
		const load: PendingLoad = { id: ++this.loadCount, autoplay };
		const wasAudible =
			Boolean(this.audio.getAttribute("src")) &&
			!this.audio.paused &&
			!this.pausing;
		this.pausing = false;

		// Show the new track right away, even while the old one fades out
		this.currentPath = trackPath;
		this.publishStatus(
			autoplay ? PLAYER_STATE.PLAYING : PLAYER_STATE.PAUSED
		);
		this.options.onTrackChanged?.();

		if (wasAudible && this.fadeDuration > 0) {
			this.pendingLoad = load;
			await this.fader.fadeTo(() => 0, this.fadeDuration);
			if (load.id !== this.loadCount) {
				// Another track was picked during the fade: that load takes over
				return;
			}
			this.pendingLoad = null;
		}
		this.fader.cancel();

		// Release the previous track's media resources before loading the next one
		this.releaseAudioSource();

		const track = this.currentTrack;
		if (track) {
			const file = this.options.app.vault.getAbstractFileByPath(
				track.fullPath
			);
			if (file instanceof TFile) {
				this.audio.src = this.options.app.vault.getResourcePath(file);
			} else if (load.autoplay) {
				// The file was moved or deleted since the playlist was indexed
				this.skipUnplayableTrack();
				return;
			}
		}
		this.updateLoop();

		this.publishStatus(PLAYER_STATE.PAUSED);
		if (track && load.autoplay) {
			this.startAudio(fadeIn || wasAudible);
		} else {
			this.audio.volume = this.targetVolume;
		}
	}

	private updateLoop() {
		this.audio.loop =
			Boolean(this.options.loopSingleTrack) && this.trackPaths.length === 1;
	}

	/**
	 * Start the loaded audio, fading it in if asked and fading is on.
	 */
	private startAudio(fadeIn: boolean) {
		this.pausing = false;
		if (fadeIn && this.fadeDuration > 0) {
			this.audio.volume = 0;
			this.playAudio();
			this.fader.fadeTo(() => this.targetVolume, this.fadeDuration);
		} else {
			this.fader.cancel();
			this.audio.volume = this.targetVolume;
			this.playAudio();
		}
	}

	private publishStatus(playerState: PLAYER_STATE) {
		const { duration } = this.status.get();
		const currentTrack = this.currentTrack;
		this.status.set({
			currentTrack,
			playerState,
			// Keep the reported duration only while the same track is loaded
			duration:
				currentTrack === this.status.get().currentTrack
					? duration
					: undefined,
		});
	}

	/**
	 * The audio element failed to load or decode the current track (for example a corrupt or unsupported file).
	 */
	private onError() {
		// Errors from releasing the source (no src attribute) aren't real failures.
		// If the track was only loaded and not playing (for example at startup without autoplay),
		// leave it: play() skips it once the user presses play.
		if (!this.audio.getAttribute("src") || this.audio.paused) {
			return;
		}
		this.skipUnplayableTrack();
	}

	/**
	 * Skip a track that can't be played (missing, moved, or unsupported file),
	 * unless several tracks in a row have failed, which would otherwise loop forever.
	 */
	private skipUnplayableTrack() {
		const track = this.currentTrack;
		console.warn(
			`Minstrel: Could not play ${track?.fullPath}`,
			this.audio.error
		);

		this.consecutiveErrors++;
		const maxErrors = Math.min(
			this.trackPaths.length,
			MAX_CONSECUTIVE_PLAYBACK_ERRORS
		);

		if (this.consecutiveErrors >= maxErrors) {
			this.consecutiveErrors = 0;
			new Notice(
				`Minstrel: Stopped playback${this.noticeSuffix} because several tracks in a row could not be played.`
			);
			this.releaseAudioSource();
			this.publishStatus(PLAYER_STATE.PAUSED);
			return;
		}

		new Notice(
			`Minstrel: Skipped "${track?.title ?? track?.fileName}" because it could not be played${this.noticeSuffix}.`
		);
		this.next();
	}

	/**
	 * Stops the player and drops its current source so Chromium frees the decoder and buffered audio.
	 * Setting src to "" doesn't do this: it points the player at the page URL instead.
	 */
	private releaseAudioSource() {
		this.audio.pause();
		this.audio.removeAttribute("src");
		this.audio.load();
	}

	/**
	 * play() returns a promise that rejects when playback is interrupted (for example by skipping tracks quickly).
	 * Those rejections are expected, so don't let them pile up as unhandled errors.
	 */
	private playAudio() {
		if (this.unloaded) {
			return;
		}
		this.audio.play().catch((error: DOMException) => {
			if (error?.name !== "AbortError") {
				console.warn("Minstrel: Could not play track", error);
			}
		});
	}
}

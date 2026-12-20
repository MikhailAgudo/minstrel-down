import { Component, Notice, TFile } from "obsidian";
import type MinstrelPlugin from "main";
import PlayQueue from "src/Player/PlayQueue";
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

/**
 * Plays the selected playlist's tracks through one audio element.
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

	private plugin: MinstrelPlugin;
	private audio: HTMLAudioElement;
	private queue = new PlayQueue();
	private currentPath: string | undefined;
	private consecutiveErrors = 0;

	constructor(plugin: MinstrelPlugin) {
		super();
		this.plugin = plugin;
		this.audio = new Audio();
	}

	onload() {
		this.audio.volume = this.plugin.settings.volume / 100;

		this.registerDomEvent(this.audio, "play", () =>
			this.publishStatus(PLAYER_STATE.PLAYING)
		);
		this.registerDomEvent(this.audio, "pause", () =>
			this.publishStatus(PLAYER_STATE.PAUSED)
		);
		this.registerDomEvent(this.audio, "ended", () => this.next());
		this.registerDomEvent(this.audio, "playing", () => {
			this.consecutiveErrors = 0;
		});
		this.registerDomEvent(this.audio, "error", () => this.onError());
		this.registerDomEvent(this.audio, "timeupdate", () =>
			this.playbackTime.set({ currentTime: this.audio.currentTime })
		);
		// The tag duration can be missing or wrong, so publish the real one once the file is loaded
		this.registerDomEvent(this.audio, "durationchange", () => {
			const duration = this.audio.duration;
			this.status.set({
				...this.status.get(),
				duration: Number.isFinite(duration) ? duration : undefined,
			});
		});
	}

	onunload() {
		// Release the audio buffers so nothing lingers after the plugin is disabled or reloaded
		this.releaseAudioSource();
	}

	get currentTrackPath(): string | undefined {
		return this.currentPath;
	}

	get currentTrack(): LocalMusicFile | undefined {
		return this.plugin.library.tracks
			.get()
			.find((track) => track.fullPath === this.currentPath);
	}

	get isPlaying(): boolean {
		return this.status.get().playerState === PLAYER_STATE.PLAYING;
	}

	private get trackPaths(): string[] {
		return this.plugin.library.tracks.get().map((track) => track.fullPath);
	}

	private get shuffle(): boolean {
		return this.plugin.settings.shuffle;
	}

	/**
	 * Start the playlist from its first track, or a random one when shuffling.
	 */
	startPlaylist(autoplay: boolean) {
		this.loadTrack(this.queue.first(this.trackPaths, this.shuffle), autoplay);
	}

	/**
	 * Load the track that was playing in the last session, if it's still in the playlist.
	 */
	restore(trackPath: string | undefined, autoplay: boolean) {
		if (trackPath && this.trackPaths.includes(trackPath)) {
			this.queue.reset();
			this.queue.recordPlayed(trackPath);
			this.loadTrack(trackPath, autoplay);
		} else {
			this.startPlaylist(autoplay);
		}
	}

	play() {
		if (!this.audio.getAttribute("src")) {
			// Nothing loaded yet, for example after switching folders
			if (this.currentTrack) {
				this.loadTrack(this.currentPath, true);
			} else {
				this.startPlaylist(true);
			}
		} else if (this.audio.error) {
			// The loaded track failed to load while paused
			this.skipUnplayableTrack();
		} else {
			this.playAudio();
		}
	}

	pause() {
		this.audio.pause();
	}

	togglePlay() {
		if (this.isPlaying) {
			this.pause();
		} else {
			this.play();
		}
	}

	next() {
		this.loadTrack(
			this.queue.next(this.trackPaths, this.currentPath, this.shuffle),
			true
		);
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
		this.loadTrack(previous, true);
	}

	/**
	 * Play a specific track, for example one picked in the song list.
	 */
	playTrack(trackPath: string) {
		if (!this.trackPaths.includes(trackPath)) {
			return;
		}
		this.queue.recordPlayed(trackPath);
		this.loadTrack(trackPath, true);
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
		const duration = Number.isFinite(this.audio.duration)
			? this.audio.duration
			: this.currentTrack?.duration;
		if (!duration) {
			return;
		}
		this.audio.currentTime = Math.min(Math.max(fraction, 0), 1) * duration;
	}

	/**
	 * @param volume 0 to 100
	 */
	setVolume(volume: number) {
		this.audio.volume = volume / 100;
	}

	/**
	 * Load a track (or nothing) into the audio element, and start playing it if asked.
	 */
	private loadTrack(trackPath: string | undefined, autoplay: boolean) {
		this.currentPath = trackPath;
		// Release the previous track's media resources before loading the next one
		this.releaseAudioSource();

		const track = this.currentTrack;
		if (track) {
			const file = this.plugin.app.vault.getAbstractFileByPath(
				track.fullPath
			);
			if (file instanceof TFile) {
				this.audio.src = this.plugin.app.vault.getResourcePath(file);
			} else if (autoplay) {
				// The file was moved or deleted since the playlist was indexed
				this.skipUnplayableTrack();
				return;
			}
		}

		this.publishStatus(PLAYER_STATE.PAUSED);
		if (track && autoplay) {
			this.playAudio();
		}
		this.plugin.onTrackChanged();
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
				"Minstrel: Stopped playback because several tracks in a row could not be played."
			);
			this.releaseAudioSource();
			this.publishStatus(PLAYER_STATE.PAUSED);
			return;
		}

		new Notice(
			`Minstrel: Skipped "${track?.title ?? track?.fileName}" because it could not be played.`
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
		this.audio.play().catch((error: DOMException) => {
			if (error?.name !== "AbortError") {
				console.warn("Minstrel: Could not play track", error);
			}
		});
	}
}

import { App, Component, Notice, Platform, TFile } from "obsidian";
import type Library from "src/Library/Library";
import Deck from "src/Player/Deck";
import PlayQueue from "src/Player/PlayQueue";
import { PLAYER_STATE } from "src/Types/Enums";
import {
	LocalMusicFile,
	PlaybackTime,
	PlayerStatus,
} from "src/Types/Interfaces";
import Store from "src/Utils/Store";
import { movePath } from "src/Utils/paths";

/**
 * How many tracks in a row may fail to play before the player stops instead of skipping again.
 */
const MAX_CONSECUTIVE_PLAYBACK_ERRORS = 5;

export interface PlayerOptions {
	app: App;
	/** Where the tracks come from */
	library: Library;
	isShuffled: () => boolean;
	/** The volume to play at, 0 to 1 (master, category and playlist volume, and mute combined) */
	getVolume: () => number;
	/** In milliseconds. 0 turns fading off. */
	getFadeDuration: () => number;
	/** Called whenever a different track is loaded, or the loaded one is renamed */
	onTrackChanged?: () => void;
	/** Loop a playlist of one track without a gap, for background loops */
	loopSingleTrack?: boolean;
	/** Added to notices so the user knows which player they're about, for example " (Weather)" */
	getNoticeSuffix?: () => string;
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

/**
 * Plays a playlist's tracks. The plugin has one player per category (see Channel.ts).
 *
 * `deck` holds the selected track. When another track is picked while it plays, that one starts on a new deck,
 * and the old deck fades out on its own at the same time (`fadingOut`). From then on, nothing but its volume
 * matters: the controls and the status shown to the user are only about `deck`.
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
	private deck: Deck;
	/** Decks of previous tracks, with a promise for when each is silent and released */
	private fadingOut = new Map<Deck, Promise<void>>();
	private queue = new PlayQueue();
	/** The selected track */
	private track: LocalMusicFile | undefined;
	/** What the user asked for. A track that fades out to pause still plays for a moment. */
	private wantsToPlay = false;
	private consecutiveErrors = 0;
	/** Set once the plugin unloads: nothing may start playing after that */
	private unloaded = false;

	constructor(options: PlayerOptions) {
		super();
		this.options = options;
		this.deck = this.createDeck();
	}

	onload() {
		this.register(
			this.options.library.tracks.subscribe(() => this.onTracksChanged())
		);
	}

	onunload() {
		this.unloaded = true;
		// Release the audio buffers so nothing lingers after the plugin is disabled or reloaded
		this.deck.release();
		this.releaseFadingOut();
	}

	private createDeck(): Deck {
		const deck = new Deck();
		// Once a deck is fading out, or the plugin unloaded, what happens to it no longer matters
		const listen = (type: string, listener: () => void) =>
			deck.audio.addEventListener(type, () => {
				if (deck === this.deck && !this.unloaded) {
					listener();
				}
			});
		listen("pause", () => this.onAudioPaused());
		listen("ended", () => this.onEnded());
		listen("playing", () => {
			this.consecutiveErrors = 0;
		});
		listen("error", () => this.onError());
		listen("timeupdate", () => this.publishTime());
		// The tag duration can be missing or wrong, so publish the real one once the file is loaded
		listen("durationchange", () => this.publishStatus());
		return deck;
	}

	get currentTrackPath(): string | undefined {
		return this.track?.fullPath;
	}

	get isPlaying(): boolean {
		return this.status.get().playerState === PLAYER_STATE.PLAYING;
	}

	/** The real duration of the current track, once it's loaded */
	get duration(): number | undefined {
		const { duration } = this.deck.audio;
		return Number.isFinite(duration) ? duration : undefined;
	}

	get currentTime(): number {
		return this.deck.audio.currentTime;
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

	/**
	 * In milliseconds. Off on iPhone and iPad: the volume of a sound can't be changed there, so a crossfade
	 * would play both tracks at full volume.
	 */
	private get fadeDuration(): number {
		return Platform.isIosApp
			? 0
			: Math.max(this.options.getFadeDuration(), 0);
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
	 * Once the playlist is indexed at startup, load the track that was playing in the last session if it's
	 * still in the playlist, or start the playlist otherwise.
	 *
	 * Indexing can take a while, so the user (or the link that opened Obsidian) may have been faster: a track
	 * that's already picked is left alone, and pressing play in the meantime counts as autoplay.
	 */
	restore(trackPath: string | undefined, autoplay: boolean) {
		if (this.track) {
			return;
		}
		const shouldPlay = autoplay || this.wantsToPlay;
		if (trackPath && this.trackPaths.includes(trackPath)) {
			this.queue.reset();
			this.queue.recordPlayed(trackPath);
			this.loadTrack(trackPath, { autoplay: shouldPlay });
		} else {
			this.startPlaylist(shouldPlay);
		}
	}

	play() {
		if (!this.deck.hasSource) {
			// Nothing loaded yet, for example after stopping because of files that can't be played
			if (this.track) {
				this.loadTrack(this.track.fullPath, { autoplay: true });
			} else {
				this.startPlaylist(true);
			}
		} else if (this.deck.audio.error) {
			// The loaded track failed to load while paused
			this.skipUnplayableTrack();
		} else if (this.deck.audio.paused) {
			this.setWantsToPlay(true);
			this.startAudio(true);
		} else if (!this.wantsToPlay) {
			// Pressed play again while fading out to pause: fade back in
			this.setWantsToPlay(true);
			this.deck.fadeTo(() => this.targetVolume, this.fadeDuration);
		}
	}

	async pause() {
		if (!this.wantsToPlay) {
			return;
		}
		// Show it as paused right away, so the play button can bring it back during the fade
		this.setWantsToPlay(false);
		const { deck } = this;
		if (deck.audio.paused) {
			return;
		}

		const faded = await deck.fadeOut(this.fadeDuration);
		if (!faded || this.wantsToPlay) {
			// Play was pressed, or another track was loaded, during the fade
			return;
		}
		deck.audio.pause();
		deck.audio.volume = this.targetVolume;
	}

	togglePlay() {
		if (this.isPlaying) {
			this.pause();
		} else {
			this.play();
		}
	}

	/**
	 * Fade out and unload the track, for example when a category is turned off.
	 * @returns once everything is silent
	 */
	async stop() {
		this.loadTrack(undefined, { autoplay: false });
		await Promise.all(this.fadingOut.values());
	}

	next() {
		this.loadTrack(this.nextTrackPath(), { autoplay: true });
	}

	previous() {
		const previous = this.queue.previous(
			this.trackPaths,
			this.currentTrackPath,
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
		if (this.track) {
			this.queue.recordPlayed(this.track.fullPath);
		}
	}

	/**
	 * A file or folder was renamed or moved: keep the current track and the history pointing at their files.
	 * Call it before the library's tracks are renamed, so the current track is found among them.
	 */
	renamePath(oldPath: string, newPath: string) {
		this.queue.renamePath(oldPath, newPath);
		if (!this.track) {
			return;
		}
		const fullPath = movePath(this.track.fullPath, oldPath, newPath);
		if (fullPath !== this.track.fullPath) {
			this.track = { ...this.track, fullPath };
			this.publishStatus();
			this.options.onTrackChanged?.();
		}
	}

	/**
	 * Seek to a fraction (0 to 1) of the current track.
	 * Uses the duration reported by the audio element, falling back to the duration from the file's tags.
	 */
	seekToFraction(fraction: number) {
		const duration = this.duration ?? this.track?.duration;
		if (!duration) {
			return;
		}
		this.deck.audio.currentTime = Math.min(Math.max(fraction, 0), 1) * duration;
	}

	/**
	 * Apply a change of volume, mute or playlist volume. A fade in progress follows the new volume by itself.
	 * @param fade whether to move to it gradually (when fading is on), rather than follow a slider
	 */
	updateVolume(fade = false) {
		if (this.targetVolume === 0) {
			// Muted: don't leave the previous track to fade out
			this.releaseFadingOut();
		}
		if (this.deck.isFading) {
			return;
		}
		this.deck.fadeTo(
			() => this.targetVolume,
			fade && this.deck.isPlaying ? this.fadeDuration : 0
		);
	}

	private nextTrackPath(): string | undefined {
		return this.queue.next(
			this.trackPaths,
			this.currentTrackPath,
			this.shuffle
		);
	}

	private findTrack(trackPath: string | undefined) {
		return this.options.library.tracks
			.get()
			.find((track) => track.fullPath === trackPath);
	}

	/**
	 * Load a track (or nothing), and start playing it if asked.
	 * When something is playing, it fades out while the new track fades in.
	 */
	private loadTrack(
		trackPath: string | undefined,
		{ autoplay, fadeIn = true }: LoadOptions
	) {
		if (this.unloaded) {
			return;
		}
		if (this.deck.isPlaying && this.fadeDuration > 0) {
			this.fadeOutDeck(this.deck);
			this.deck = this.createDeck();
		} else {
			// Release the previous track's media resources before loading the next one
			this.deck.release();
		}
		this.updateLoop();

		this.track = this.findTrack(trackPath);
		this.setWantsToPlay(autoplay);
		this.publishTime();
		this.options.onTrackChanged?.();

		if (this.track) {
			const file = this.options.app.vault.getAbstractFileByPath(
				this.track.fullPath
			);
			if (file instanceof TFile) {
				this.deck.audio.src = this.options.app.vault.getResourcePath(file);
			} else if (autoplay) {
				// The file was moved or deleted since the playlist was indexed
				this.skipUnplayableTrack();
				return;
			}
		}

		if (this.track && autoplay) {
			this.startAudio(fadeIn);
		} else {
			this.deck.audio.volume = this.targetVolume;
		}
	}

	private fadeOutDeck(deck: Deck) {
		const released = deck.fadeOut(this.fadeDuration).then(() => {
			deck.release();
			this.fadingOut.delete(deck);
		});
		this.fadingOut.set(deck, released);
	}

	private releaseFadingOut() {
		this.fadingOut.forEach((_, deck) => deck.release());
	}

	/**
	 * Start the loaded audio, fading it in if asked and fading is on.
	 */
	private startAudio(fadeIn: boolean) {
		const fadeDuration = fadeIn ? this.fadeDuration : 0;
		if (fadeDuration > 0) {
			this.deck.audio.volume = 0;
		}
		this.deck.fadeTo(() => this.targetVolume, fadeDuration);
		this.playAudio();
	}

	private updateLoop() {
		this.deck.audio.loop =
			Boolean(this.options.loopSingleTrack) &&
			this.options.library.tracks.get().length === 1;
	}

	private setWantsToPlay(wantsToPlay: boolean) {
		this.wantsToPlay = wantsToPlay;
		this.publishStatus();
	}

	private publishStatus() {
		this.status.set({
			currentTrack: this.track,
			playerState:
				this.track && this.wantsToPlay
					? PLAYER_STATE.PLAYING
					: PLAYER_STATE.PAUSED,
			duration: this.duration,
		});
	}

	private publishTime() {
		this.playbackTime.set({ currentTime: this.currentTime });
	}

	/**
	 * The playlist was re-indexed. The current track keeps playing, even if it's no longer in the playlist.
	 */
	private onTracksChanged() {
		// A single background track loops; once more tracks are added, it should move on to them instead
		this.updateLoop();

		// The track's tags may have been edited, or read for the first time
		const track = this.findTrack(this.currentTrackPath);
		if (track && track !== this.track) {
			this.track = track;
			this.publishStatus();
		}
	}

	/**
	 * The audio paused. Usually the player did that itself, but the system can too, for example on mobile when
	 * another app starts playing.
	 */
	private onAudioPaused() {
		// The event arrives late, so check that it still holds. A track that ends pauses too: see onEnded().
		const { paused, ended } = this.deck.audio;
		if (paused && !ended && this.wantsToPlay) {
			this.setWantsToPlay(false);
		}
	}

	private onEnded() {
		// When the track ended while fading out to pause, the next one is loaded but doesn't play
		this.loadTrack(this.nextTrackPath(), {
			autoplay: this.wantsToPlay,
			fadeIn: false,
		});
	}

	/**
	 * The current track failed to load or decode (for example a corrupt or unsupported file).
	 */
	private onError() {
		// Errors from releasing the source aren't real failures. If the track was only loaded and not playing (for
		// example at startup without autoplay), leave it: play() skips it once the user presses play.
		if (this.deck.hasSource && this.wantsToPlay) {
			this.skipUnplayableTrack();
		}
	}

	/**
	 * Skip a track that can't be played (missing, moved, or unsupported file),
	 * unless several tracks in a row have failed, which would otherwise loop forever.
	 */
	private skipUnplayableTrack() {
		const suffix = this.options.getNoticeSuffix?.() ?? "";
		const title = this.track?.title ?? this.track?.fileName;
		console.warn(
			`Minstrel: Could not play ${this.currentTrackPath}`,
			this.deck.audio.error
		);

		this.consecutiveErrors++;
		const maxErrors = Math.min(
			this.trackPaths.length,
			MAX_CONSECUTIVE_PLAYBACK_ERRORS
		);

		if (this.consecutiveErrors >= maxErrors) {
			this.consecutiveErrors = 0;
			new Notice(
				maxErrors > 1
					? `Minstrel: Stopped playback${suffix} because several tracks in a row could not be played.`
					: `Minstrel: Stopped playback${suffix} because "${title}" could not be played.`
			);
			this.deck.release();
			this.setWantsToPlay(false);
			return;
		}

		new Notice(
			`Minstrel: Skipped "${title}" because it could not be played${suffix}.`
		);
		this.next();
	}

	/**
	 * play() returns a promise that rejects when playback is interrupted (for example by skipping tracks quickly)
	 * or when the file can't be played, which onError() handles. Those rejections are expected, so don't let
	 * them pile up as unhandled errors.
	 */
	private playAudio() {
		const { deck } = this;
		deck.audio.play().catch((error: DOMException) => {
			if (error?.name === "AbortError") {
				return;
			}
			console.warn("Minstrel: Could not play track", error);
			if (
				error?.name === "NotAllowedError" &&
				deck === this.deck &&
				deck.audio.paused
			) {
				// Mobile only allows playback after a tap, so autoplay can be refused
				this.setWantsToPlay(false);
			}
		});
	}
}

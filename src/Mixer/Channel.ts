import { App, Component } from "obsidian";
import { MUSIC_CATEGORY_ID, findCategory } from "src/Categories";
import Library from "src/Library/Library";
import type MetadataCache from "src/Library/MetadataCache";
import Player from "src/Player/Player";
import { getPlaylistVolumeFraction } from "src/Playlists";
import type { MinstrelSettings } from "src/Settings/settingsData";
import { Category, SceneCategory } from "src/Types/Interfaces";
import Store from "src/Utils/Store";

/** What the channels need from the plugin */
export interface ChannelContext {
	app: App;
	settings: () => MinstrelSettings;
	metadataCache: MetadataCache;
	/** The volume of all channels together, 0 to 1. 0 when muted. */
	getMasterVolume: () => number;
	/** Shows the changed settings everywhere at once, and saves them a moment later */
	requestSaveSettings: () => void;
	/** Called whenever a different song of the music is loaded, or the loaded one is renamed */
	onMusicTrackChanged: () => void;
}

/**
 * Plays one category: `library` keeps its selected playlist's songs in sync with the vault, and `player`
 * plays them. Which playlist is selected, and how loud, is stored in the category's settings.
 */
export default class Channel extends Component {
	readonly categoryId: string;
	readonly library: Library;
	readonly player: Player;
	/** Whether it's playing, or will be once the playlist that was picked is indexed */
	readonly isOn = new Store(false);
	/** Whether the playlist that's being indexed should play after that */
	private isStarting = false;
	private context: ChannelContext;

	constructor(categoryId: string, context: ChannelContext) {
		super();
		this.categoryId = categoryId;
		this.context = context;
		const { app, settings, metadataCache } = context;

		this.library = this.addChild(
			new Library({
				app,
				settings,
				metadataCache,
				getPlaylistId: () => this.playlistId,
				isMusic: this.isMusic,
			})
		);
		this.player = this.addChild(
			new Player({
				app,
				library: this.library,
				// The background always plays in random order, so long sessions don't hear the same sequence
				isShuffled: () => !this.isMusic || settings().shuffle,
				getVolume: () => this.volume,
				getFadeDuration: () => settings().fadeDuration,
				onTrackChanged: this.isMusic ? context.onMusicTrackChanged : undefined,
				loopSingleTrack: !this.isMusic,
				getNoticeSuffix: () =>
					this.isMusic ? "" : ` (${this.category?.name ?? "removed"})`,
			})
		);
	}

	onload() {
		this.register(this.player.status.subscribe(() => this.updateIsOn()));
	}

	/**
	 * Whatever started or stopped it, tell the rest of the plugin, and remember it to resume with autoplay.
	 */
	private updateIsOn() {
		const isOn = this.isStarting || this.player.isPlaying;
		if (isOn === this.isOn.get()) {
			return;
		}
		this.isOn.set(isOn);
		if (this.category) {
			this.category.playing = isOn;
			this.context.requestSaveSettings();
		}
	}

	private get isMusic(): boolean {
		return this.categoryId === MUSIC_CATEGORY_ID;
	}

	/** Undefined once the category is removed, while its channel is still fading out */
	private get category(): Category | undefined {
		return findCategory(this.context.settings(), this.categoryId);
	}

	/** Id of the selected playlist, or "" when the category is off */
	get playlistId(): string {
		return this.category?.playlist ?? "";
	}

	/**
	 * From 0 to 1: the master volume, times the category's volume, times the playlist's own volume.
	 */
	private get volume(): number {
		return (
			this.context.getMasterVolume() *
			((this.category?.volume ?? 0) / 100) *
			getPlaylistVolumeFraction(this.context.settings(), this.playlistId)
		);
	}

	/**
	 * Play a playlist the user picked. The one that's already selected resumes instead of starting over.
	 * @param playlistId a playlist's id, or "" to turn the category off. The music only pauses then, so it
	 * always has a playlist for the play button to go on with.
	 */
	async select(playlistId: string) {
		if (!playlistId && this.isMusic) {
			this.isStarting = false;
			this.player.pause();
			this.updateIsOn();
			return;
		}
		if (playlistId && playlistId === this.playlistId) {
			this.player.play();
			return;
		}
		await this.change(playlistId);
	}

	/**
	 * Switch to another playlist, index it, and start it from a random track (or the first, without shuffle).
	 * @param playlistId a playlist's id, or "" to turn the category off
	 * @param autoplay whether to start playing right away
	 */
	async change(playlistId: string, autoplay = true) {
		const { category } = this;
		if (!category) {
			return;
		}
		category.playlist = playlistId;
		this.isStarting = Boolean(playlistId) && autoplay;
		this.context.requestSaveSettings();
		this.updateIsOn();

		if (!playlistId) {
			// The previous playlist fades out while its songs are cleared
			this.player.stop();
		}
		await this.library.refresh("switch");
		// The user may have picked yet another playlist while this one was indexing
		if (playlistId && this.playlistId === playlistId) {
			// Read again rather than using `autoplay`: the music may have been turned off meanwhile
			const isStarting = this.isStarting;
			this.isStarting = false;
			this.player.startPlaylist(isStarting);
			this.updateIsOn();
		}
	}

	/**
	 * Do what a scene says. A playlist that's playing already goes on, at the scene's volume.
	 */
	async playScene({ playlist, volume }: SceneCategory) {
		if (playlist === null || !this.category) {
			return;
		}
		if (playlist) {
			this.category.volume = volume;
		}
		if (playlist === this.playlistId) {
			this.player.updateVolume(true);
		}
		await this.select(playlist);
	}

	/**
	 * Load what was selected in the last session. The music goes on with the song that was playing.
	 */
	restore(autoplay: boolean) {
		this.player.restore(
			this.isMusic ? this.context.settings().currentTrackPath : undefined,
			autoplay
		);
	}

	/**
	 * A playlist's folders, songs, subfolder option or volume were edited.
	 */
	onPlaylistEdited(playlistId: string, sourcesChanged: boolean) {
		if (playlistId !== this.playlistId) {
			return;
		}
		this.player.updateVolume();
		if (sourcesChanged) {
			this.library.refresh("switch");
		}
	}

	/**
	 * A file or folder was renamed or moved: keep the songs pointing at their files.
	 */
	renamePath(oldPath: string, newPath: string) {
		this.player.renamePath(oldPath, newPath);
		this.library.renamePath(oldPath, newPath);
	}
}

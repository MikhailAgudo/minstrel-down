import { App, Component } from "obsidian";
import { MUSIC_CATEGORY_ID, findCategory } from "src/Categories";
import Library from "src/Library/Library";
import type MetadataCache from "src/Library/MetadataCache";
import Player from "src/Player/Player";
import { getPlaylistVolumeFraction } from "src/Playlists";
import type { MinstrelSettings } from "src/Settings/settingsData";
import { Category } from "src/Types/Interfaces";

/** What the channels need from the plugin */
export interface ChannelContext {
	app: App;
	settings: () => MinstrelSettings;
	metadataCache: MetadataCache;
	/** The volume of all channels together, 0 to 1. 0 when muted. */
	getMasterVolume: () => number;
	saveSettings: () => void;
	/** Saves a moment later, for changes that can come many at a time */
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
		// Remember whether it's playing, whatever started or stopped it, to resume it with autoplay
		this.register(
			this.player.status.subscribe(() => {
				const { category } = this;
				const { isPlaying } = this.player;
				if (category && category.playing !== isPlaying) {
					category.playing = isPlaying;
					this.context.requestSaveSettings();
				}
			})
		);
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
			this.player.pause();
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
		this.context.saveSettings();

		if (!playlistId) {
			// The previous playlist fades out while its songs are cleared
			this.player.stop();
		}
		await this.library.refresh("switch");
		// The user may have picked yet another playlist while this one was indexing
		if (playlistId && this.playlistId === playlistId) {
			this.player.startPlaylist(autoplay);
		}
	}

	/**
	 * Load what was selected in the last session, and play it if autoplay is on. The background only plays if
	 * it was playing.
	 */
	restore() {
		const { autoplay, currentTrackPath } = this.context.settings();
		if (this.isMusic) {
			this.player.restore(currentTrackPath, autoplay);
		} else {
			this.player.restore(
				undefined,
				autoplay && Boolean(this.category?.playing)
			);
		}
	}

	/**
	 * A playlist's folders, subfolder option or volume were edited.
	 */
	onPlaylistEdited(playlistId: string, foldersChanged: boolean) {
		if (playlistId !== this.playlistId) {
			return;
		}
		this.player.updateVolume();
		if (foldersChanged) {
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

import { Component, Debouncer, Notice, TAbstractFile, TFolder, debounce } from "obsidian";
import type MinstrelPlugin from "main";
import MetadataCache from "src/Library/MetadataCache";
import { MY_MUSIC_PLAYLIST_ID, getPlaylistFolder } from "src/Playlists";
import { LocalMusicFile } from "src/Types/Interfaces";
import getVaultMusicFiles, { isMusicFile } from "src/Utils/getAllMusicFiles";
import { isPathInFolder } from "src/Utils/paths";
import Store from "src/Utils/Store";

/**
 * How many files are parsed for metadata at the same time while indexing.
 */
const INDEX_CONCURRENCY = 4;

/**
 * How long to wait after a vault change before updating the playlist, so a batch of changes
 * (such as copying an album into the folder) updates it once.
 */
const REFRESH_DELAY = 2000;

/**
 * The songs of the selected playlist, kept in sync with the vault.
 */
export default class Library extends Component {
	/** The selected playlist's songs */
	tracks: Store<LocalMusicFile[]> = new Store<LocalMusicFile[]>([]);

	private plugin: MinstrelPlugin;
	private metadataCache: MetadataCache;
	private refreshSoon: Debouncer<[], Promise<void>>;
	private running: { playlistId: string; promise: Promise<void> } | null =
		null;
	private queued: Promise<void> | null = null;
	private notify = false;

	constructor(plugin: MinstrelPlugin) {
		super();
		this.plugin = plugin;
		// Song metadata lives in its own cache file rather than in data.json, so saving settings stays cheap
		this.metadataCache = new MetadataCache(
			plugin.app,
			`${
				plugin.manifest.dir ??
				`${plugin.app.vault.configDir}/plugins/${plugin.manifest.id}`
			}/metadata-cache.json`
		);
		this.refreshSoon = debounce(
			() => this.refresh({ notify: false }),
			REFRESH_DELAY,
			true
		);
	}

	/**
	 * Loads the metadata cache. The first time, it's filled from the index older versions kept in data.json.
	 */
	async loadCache(legacyIndex: LocalMusicFile[]) {
		if (!(await this.metadataCache.load())) {
			this.metadataCache.seed(legacyIndex);
		}
	}

	onunload() {
		this.refreshSoon.cancel();
		this.metadataCache.flush();
	}

	/**
	 * Re-index the selected playlist's folder. Only new or changed files are parsed; the rest come from the
	 * metadata cache. The track that's playing isn't interrupted.
	 *
	 * @param notify show progress notices. Used when the user asked for it; background refreshes are quiet.
	 */
	refresh({ notify }: { notify: boolean }): Promise<void> {
		this.notify = this.notify || notify;
		const playlistId = this.plugin.settings.playlist;

		// Already indexing this playlist: run once more when it's done, so changes made meanwhile are picked up.
		// Several calls in the meantime share that one extra run.
		if (this.running?.playlistId === playlistId) {
			if (!this.queued) {
				this.queued = this.running.promise.then(() => {
					this.queued = null;
					return this.refresh({ notify: false });
				});
			}
			return this.queued;
		}

		const promise: Promise<void> = this.index(playlistId).finally(() => {
			if (this.running?.promise === promise) {
				this.running = null;
				this.notify = false;
			}
		});
		this.running = { playlistId, promise };
		return promise;
	}

	private async index(playlistId: string) {
		const folder = getPlaylistFolder(this.plugin.settings, playlistId);
		const isMyMusic = playlistId === MY_MUSIC_PLAYLIST_ID;

		if (folder === null) {
			if (isMyMusic && this.notify) {
				new Notice(
					"Minstrel: Set the music folder in settings to use My Music."
				);
			}
			this.tracks.set([]);
			return;
		}

		if (this.notify) {
			new Notice("Minstrel: Indexing music files...");
		}

		const songs = await this.indexFolder(folder);

		// The user may have switched playlists while indexing. Don't overwrite the new one.
		if (this.plugin.settings.playlist !== playlistId) {
			return;
		}

		this.tracks.set(songs);

		if (this.notify) {
			new Notice(
				`Minstrel: Indexing complete. ${songs.length} songs were indexed.`
			);
			if (songs.length === 0) {
				new Notice(`Minstrel: No music files were found in ${folder}.`);
			}
		}
	}

	/**
	 * Builds the metadata index for every music file in a folder, a few files at a time.
	 */
	async indexFolder(folderPath: string): Promise<LocalMusicFile[]> {
		const files = getVaultMusicFiles(this.plugin.app, folderPath);
		const songs: LocalMusicFile[] = new Array(files.length);
		let nextFile = 0;

		const worker = async () => {
			while (nextFile < files.length) {
				const index = nextFile++;
				songs[index] = await this.metadataCache.get(files[index]);
			}
		};

		await Promise.all(
			Array.from(
				{ length: Math.min(INDEX_CONCURRENCY, files.length) },
				worker
			)
		);

		return songs;
	}

	/**
	 * Keep the playlist in sync with the vault: music files added, removed, changed or moved in the playing
	 * folder update the playlist a moment later, instead of re-scanning the whole folder on a timer.
	 *
	 * Call once the layout is ready: before that, the vault fires a create event for every file.
	 */
	registerVaultEvents() {
		const { vault } = this.plugin.app;

		this.registerEvent(
			vault.on("create", (file) => this.onVaultChange(file, file.path))
		);
		this.registerEvent(
			vault.on("modify", (file) => this.onVaultChange(file, file.path))
		);
		this.registerEvent(
			vault.on("delete", (file) => {
				this.metadataCache.delete(file.path);
				this.onVaultChange(file, file.path);
			})
		);
		this.registerEvent(
			vault.on("rename", (file, oldPath) => {
				this.metadataCache.rename(oldPath, file.path);
				if (file instanceof TFolder) {
					this.plugin.onFolderRenamed(oldPath, file.path);
				}
				this.onVaultChange(file, file.path, oldPath);
			})
		);
	}

	/**
	 * Schedules a refresh when a music file or folder changed in (or around) the playing folder.
	 */
	private onVaultChange(file: TAbstractFile, ...paths: string[]) {
		if (!(file instanceof TFolder) && !isMusicFile(file)) {
			return;
		}

		const folder = getPlaylistFolder(this.plugin.settings);
		if (folder === null) {
			return;
		}

		const affectsPlaylist = paths.some(
			(path) =>
				isPathInFolder(path, folder) ||
				// A folder containing the playlist folder was moved or deleted
				(file instanceof TFolder && isPathInFolder(folder, path))
		);

		if (affectsPlaylist) {
			this.refreshSoon();
		}
	}
}

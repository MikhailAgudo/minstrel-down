import { Component, Debouncer, Notice, TAbstractFile, TFolder, debounce } from "obsidian";
import type MinstrelPlugin from "main";
import MetadataCache from "src/Library/MetadataCache";
import { findPlaylist, getPlaylistFolder } from "src/Playlists";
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
 * Why a refresh runs, which decides what the user is told:
 * - background: nothing (vault changes, startup)
 * - switch: only a problem, such as an empty folder (the user picked a playlist)
 * - manual: progress and the result (the user asked to re-index)
 */
export type RefreshReason = "background" | "switch" | "manual";

const REASON_PRIORITY: Record<RefreshReason, number> = {
	background: 0,
	switch: 1,
	manual: 2,
};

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
	private reason: RefreshReason = "background";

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
			() => this.refresh("background"),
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
	 * @param reason decides which notices are shown (see RefreshReason)
	 */
	refresh(reason: RefreshReason): Promise<void> {
		if (REASON_PRIORITY[reason] > REASON_PRIORITY[this.reason]) {
			this.reason = reason;
		}
		const playlistId = this.plugin.settings.playlist;

		// Already indexing this playlist: run once more when it's done, so changes made meanwhile are picked up.
		// Several calls in the meantime share that one extra run.
		if (this.running?.playlistId === playlistId) {
			if (!this.queued) {
				this.queued = this.running.promise.then(() => {
					this.queued = null;
					return this.refresh("background");
				});
			}
			return this.queued;
		}

		const promise: Promise<void> = this.index(playlistId).finally(() => {
			if (this.running?.promise === promise) {
				this.running = null;
				this.reason = "background";
			}
		});
		this.running = { playlistId, promise };
		return promise;
	}

	private async index(playlistId: string) {
		const playlist = findPlaylist(this.plugin.settings, playlistId);
		const folder = getPlaylistFolder(this.plugin.settings, playlistId);

		if (!playlist || folder === null) {
			if (this.reason !== "background") {
				new Notice(
					"Minstrel: Add a playlist in the Minstrel settings to start playing music."
				);
			}
			this.tracks.set([]);
			return;
		}

		if (this.reason === "manual") {
			new Notice(`Minstrel: Indexing "${playlist.name}"...`);
		}

		const songs = await this.indexFolder(folder);

		// The user may have switched playlists while indexing. Don't overwrite the new one.
		if (this.plugin.settings.playlist !== playlistId) {
			return;
		}

		this.tracks.set(songs);

		if (songs.length === 0 && this.reason !== "background") {
			new Notice(
				`Minstrel: No music files were found in "${folder}" for the playlist "${playlist.name}".`
			);
		} else if (this.reason === "manual") {
			new Notice(
				`Minstrel: "${playlist.name}" has ${songs.length} songs.`
			);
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

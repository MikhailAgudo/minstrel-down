import {
	App,
	Component,
	Debouncer,
	Notice,
	TAbstractFile,
	TFile,
	TFolder,
	debounce,
} from "obsidian";
import type MetadataCache from "src/Library/MetadataCache";
import { PlaylistSettings, findPlaylist, getPlaylistFolders } from "src/Playlists";
import { LocalMusicFile, PlaylistRole } from "src/Types/Interfaces";
import {
	getMusicFilesInFolders,
	isMusicPath,
	moveSong,
} from "src/Utils/musicFiles";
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
 * - manual: progress and the result (the user asked to re-index, which also reads every song's tags again)
 */
export type RefreshReason = "background" | "switch" | "manual";

const REASON_PRIORITY: Record<RefreshReason, number> = {
	background: 0,
	switch: 1,
	manual: 2,
};

export interface LibraryOptions {
	app: App;
	settings: () => PlaylistSettings;
	metadataCache: MetadataCache;
	/** Id of the playlist this library follows */
	getPlaylistId: () => string;
	/** Whether this library holds the music or the ambience. Decides how notices word things. */
	role: PlaylistRole;
}

/** How notices name the playlist of each role */
const ROLE_NOUN: Record<PlaylistRole, string> = {
	music: "playlist",
	ambience: "ambience",
};

/**
 * The songs of one selected playlist (the music, or the ambience), kept in sync with the vault.
 */
export default class Library extends Component {
	/** The selected playlist's songs */
	tracks: Store<LocalMusicFile[]> = new Store<LocalMusicFile[]>([]);

	private options: LibraryOptions;
	private refreshSoon: Debouncer<[], Promise<void>>;
	private running: { playlistId: string; promise: Promise<void> } | null =
		null;
	/** The run that follows the one in progress */
	private queued: Promise<void> | null = null;
	private queuedReason: RefreshReason = "background";

	constructor(options: LibraryOptions) {
		super();
		this.options = options;
		this.refreshSoon = debounce(
			() => this.refresh("background"),
			REFRESH_DELAY,
			true
		);
	}

	onunload() {
		this.refreshSoon.cancel();
	}

	get playlistId(): string {
		return this.options.getPlaylistId();
	}

	/**
	 * Re-index the selected playlist's folder. Only new or changed files are parsed; the rest come from the
	 * metadata cache. The track that's playing isn't interrupted.
	 *
	 * @param reason decides which notices are shown (see RefreshReason)
	 */
	refresh(reason: RefreshReason): Promise<void> {
		const playlistId = this.playlistId;

		if (this.running?.playlistId === playlistId) {
			return this.refreshAfter(this.running.promise, reason);
		}

		const promise: Promise<void> = this.index(playlistId, reason).finally(
			() => {
				if (this.running?.promise === promise) {
					this.running = null;
				}
			}
		);
		this.running = { playlistId, promise };
		return promise;
	}

	/**
	 * Already indexing this playlist: run once more when it's done, so changes made meanwhile are picked up.
	 * Several calls in the meantime share that one extra run, which tells the user what any of them would.
	 */
	private refreshAfter(
		running: Promise<void>,
		reason: RefreshReason
	): Promise<void> {
		if (!this.queued) {
			this.queuedReason = reason;
			this.queued = running.then(() => {
				this.queued = null;
				return this.refresh(this.queuedReason);
			});
		} else if (REASON_PRIORITY[reason] > REASON_PRIORITY[this.queuedReason]) {
			this.queuedReason = reason;
		}
		return this.queued;
	}

	private async index(playlistId: string, reason: RefreshReason) {
		const settings = this.options.settings();
		const playlist = findPlaylist(settings, playlistId);
		const folders = getPlaylistFolders(settings, playlistId);

		if (!playlist || folders.length === 0) {
			// No ambience is a normal state; no music playlist means there's nothing to play
			if (reason !== "background" && this.options.role === "music") {
				new Notice(
					"Minstrel: Add a playlist in the Minstrel settings to start playing music."
				);
			}
			this.tracks.set([]);
			return;
		}

		if (reason === "manual") {
			new Notice(`Minstrel: Indexing "${playlist.name}"...`);
		}

		const songs = await this.indexFiles(
			getMusicFilesInFolders(
				this.options.app,
				folders,
				playlist.includeSubfolders
			),
			reason === "manual"
		);

		// The user may have switched playlists while indexing. Don't overwrite the new one.
		if (this.playlistId !== playlistId) {
			return;
		}

		this.tracks.set(songs);

		if (songs.length === 0 && reason !== "background") {
			new Notice(
				`Minstrel: No music files were found in the ${
					folders.length === 1 ? `folder "${folders[0]}"` : "folders"
				} of the ${ROLE_NOUN[this.options.role]} "${playlist.name}".`
			);
		} else if (reason === "manual") {
			new Notice(
				`Minstrel: "${playlist.name}" has ${songs.length} ${
					songs.length === 1 ? "song" : "songs"
				}.`
			);
		}
	}

	/**
	 * Builds the metadata index for the given music files, a few files at a time.
	 */
	private async indexFiles(
		files: TFile[],
		reread: boolean
	): Promise<LocalMusicFile[]> {
		const songs: LocalMusicFile[] = new Array(files.length);
		let nextFile = 0;

		const worker = async () => {
			while (nextFile < files.length) {
				const index = nextFile++;
				songs[index] = await this.options.metadataCache.get(
					files[index],
					reread
				);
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
	 * A file or folder was renamed or moved: update the songs right away, rather than with the next refresh,
	 * so they can be played in the meantime.
	 */
	renamePath(oldPath: string, newPath: string) {
		const tracks = this.tracks.get();
		const renamed = tracks.map((track) => moveSong(track, oldPath, newPath));
		if (renamed.some((track, index) => track !== tracks[index])) {
			this.tracks.set(renamed);
		}
	}

	/**
	 * Schedules a refresh when a music file or folder changed in (or around) the playlist's folders.
	 * Called by the plugin for every vault create, modify, delete and rename.
	 */
	onVaultChange(file: TAbstractFile, ...paths: string[]) {
		// Look at every path: a renamed file may have lost its music extension
		if (!(file instanceof TFolder) && !paths.some(isMusicPath)) {
			return;
		}

		const folders = getPlaylistFolders(
			this.options.settings(),
			this.playlistId
		);

		const affectsPlaylist = folders.some((folder) =>
			paths.some(
				(path) =>
					isPathInFolder(path, folder) ||
					// A folder containing the playlist folder was moved or deleted
					(file instanceof TFolder && isPathInFolder(folder, path))
			)
		);

		if (affectsPlaylist) {
			this.refreshSoon();
		}
	}
}

import {
	App,
	Debouncer,
	FileSystemAdapter,
	Platform,
	TFile,
	debounce,
} from "obsidian";
// The core build has no Node.js dependencies, so it also loads on mobile
import { parseBuffer } from "music-metadata/lib/core";
import { LocalMusicFile } from "src/Types/Interfaces";
import { getMusicFileMimeType } from "src/Utils/musicFiles";

/**
 * Metadata of every music file that has been parsed, keyed by vault path and kept in a cache file in the
 * plugin folder. Files whose size and modified time haven't changed are never parsed again, across restarts.
 */
export default class MetadataCache {
	private app: App;
	private cacheFilePath: string;
	private entries: Map<string, LocalMusicFile> = new Map();
	private requestSave: Debouncer<[], Promise<void>>;

	constructor(app: App, cacheFilePath: string) {
		this.app = app;
		this.cacheFilePath = cacheFilePath;
		this.requestSave = debounce(() => this.save(), 2000, true);
	}

	/**
	 * Loads the cache file. Returns false when there is none yet (first run, or upgrading from an older version).
	 */
	async load(): Promise<boolean> {
		const adapter = this.app.vault.adapter;
		try {
			if (!(await adapter.exists(this.cacheFilePath))) {
				return false;
			}
			const songs: LocalMusicFile[] = JSON.parse(
				await adapter.read(this.cacheFilePath)
			);
			// Already on disk: no need to write it back
			this.add(songs);
			return true;
		} catch (error) {
			console.warn("Minstrel: Could not read the metadata cache", error);
			return false;
		}
	}

	/**
	 * Adds already parsed songs, for example the index older versions kept in data.json.
	 */
	seed(songs: LocalMusicFile[]) {
		this.add(songs);
		this.requestSave();
	}

	private add(songs: LocalMusicFile[]) {
		songs.forEach((song) => {
			if (song.mtime !== undefined && song.size !== undefined) {
				this.entries.set(song.fullPath, song);
			}
		});
	}

	/**
	 * Writes the cache file, dropping entries for files that no longer exist.
	 */
	async save() {
		// While Obsidian starts, the vault may not know every file yet: dropping entries then would empty the
		// cache, and every song would be parsed again
		if (this.app.workspace.layoutReady) {
			for (const path of this.entries.keys()) {
				if (
					!(this.app.vault.getAbstractFileByPath(path) instanceof TFile)
				) {
					this.entries.delete(path);
				}
			}
		}

		try {
			await this.app.vault.adapter.write(
				this.cacheFilePath,
				JSON.stringify(Array.from(this.entries.values()))
			);
		} catch (error) {
			console.warn("Minstrel: Could not save the metadata cache", error);
		}
	}

	/**
	 * Saves now if a save is waiting, for example when the plugin unloads.
	 */
	flush() {
		this.requestSave.run();
	}

	/**
	 * Returns the metadata of one music file, from the cache when the file hasn't changed.
	 * A file that can't be parsed still gets an entry so one bad file doesn't break the whole index.
	 */
	async get(file: TFile): Promise<LocalMusicFile> {
		const cached = this.entries.get(file.path);
		if (
			cached &&
			cached.mtime === file.stat.mtime &&
			cached.size === file.stat.size
		) {
			return cached;
		}

		let song: LocalMusicFile = {
			fileName: file.name,
			fullPath: file.path,
			title: file.basename,
			artist: undefined,
			album: undefined,
			duration: undefined,
			mtime: file.stat.mtime,
			size: file.stat.size,
		};

		try {
			const metadata = await this.parse(file);
			song = {
				...song,
				title: metadata.common.title || file.basename,
				artist: metadata.common.artist,
				album: metadata.common.album,
				duration: metadata.format.duration,
			};
		} catch (error) {
			console.warn(
				`Minstrel: Could not read metadata for ${file.path}`,
				error
			);
		}

		this.entries.set(file.path, song);
		this.requestSave();
		return song;
	}

	/**
	 * On desktop, parse straight from disk: music-metadata then reads only the parts of the file that hold
	 * tags and format headers instead of loading the whole file into memory.
	 * On mobile there is no file system access, so the file is read through the vault.
	 */
	private async parse(file: TFile) {
		const adapter = this.app.vault.adapter;
		if (Platform.isDesktopApp && adapter instanceof FileSystemAdapter) {
			// Loaded only on desktop: the full build of music-metadata needs Node's fs module
			const { parseFile } = await import("music-metadata");
			return parseFile(adapter.getFullPath(file.path), {
				skipCovers: true,
			});
		}

		return this.app.vault.readBinary(file).then((arrayBuffer) =>
			parseBuffer(
				new Uint8Array(arrayBuffer),
				getMusicFileMimeType(file.extension) ?? "audio/mpeg",
				{ skipCovers: true }
			)
		);
	}

	/**
	 * Moves entries after a file or folder was renamed, so moved files don't need to be parsed again.
	 */
	rename(oldPath: string, newPath: string) {
		const moved: [string, LocalMusicFile][] = [];
		this.entries.forEach((song, path) => {
			if (path === oldPath || path.startsWith(`${oldPath}/`)) {
				const fullPath = newPath + path.slice(oldPath.length);
				moved.push([
					path,
					{
						...song,
						fullPath,
						fileName: fullPath.split("/").pop() ?? song.fileName,
					},
				]);
			}
		});

		moved.forEach(([path, song]) => {
			this.entries.delete(path);
			this.entries.set(song.fullPath, song);
		});

		if (moved.length > 0) {
			this.requestSave();
		}
	}

	delete(path: string) {
		if (this.entries.delete(path)) {
			this.requestSave();
		}
	}

	clear() {
		this.entries.clear();
	}
}

import { describe, expect, it } from "vitest";
import { createPlaylist } from "src/Playlists";
import {
	DEFAULT_SETTINGS,
	MY_MUSIC_PLAYLIST_ID,
	SETTINGS_VERSION,
	migrateSettings,
} from "src/Settings/settingsData";

describe("migrateSettings", () => {
	it("returns the defaults for a new install", () => {
		const result = migrateSettings(null);
		expect(result.settings).toEqual(DEFAULT_SETTINGS);
		expect(result.changed).toBe(false);
		expect(result.legacyIndex).toEqual([]);
	});

	it("converts Soundscapes-era settings", () => {
		const song = { fullPath: "Music/a.mp3", fileName: "a.mp3", title: "A" };
		const result = migrateSettings({
			soundscape: "CUSTOM_tavern",
			customSoundscapes: [
				{ id: "tavern", name: "Tavern", folder: "Music/Tavern" },
			],
			myMusicShuffle: false,
			myMusicIndex: [song],
			myMusicFolderPath: "Music",
			reindexFrequency: "5",
			currentTrackIndex: 3,
			volume: 60,
		});

		expect(result.changed).toBe(true);
		expect(result.legacyIndex).toEqual([song]);
		expect(result.legacyTrackIndex).toBe(3);
		expect(result.settings).toEqual({
			...DEFAULT_SETTINGS,
			settingsVersion: SETTINGS_VERSION,
			playlist: "tavern",
			playlists: [
				createPlaylist("tavern", "Tavern", ["Music/Tavern"]),
				createPlaylist(MY_MUSIC_PLAYLIST_ID, "My Music", ["Music"]),
			],
			shuffle: false,
			volume: 60,
		});
		expect(result.settings).not.toHaveProperty("myMusicIndex");
		expect(result.settings).not.toHaveProperty("myMusicFolderPath");
		expect(result.settings).not.toHaveProperty("reindexFrequency");
	});

	it("turns My Music into a regular playlist (version 1)", () => {
		const result = migrateSettings({
			settingsVersion: 1,
			playlist: "MY_MUSIC",
			playlists: [{ id: "a", name: "A", folder: "A" }],
			myMusicFolderPath: "Music",
			shuffle: true,
		});
		expect(result.changed).toBe(true);
		expect(result.settings.playlist).toBe(MY_MUSIC_PLAYLIST_ID);
		expect(result.settings.playlists).toEqual([
			createPlaylist("a", "A", ["A"]),
			createPlaylist(MY_MUSIC_PLAYLIST_ID, "My Music", ["Music"]),
		]);
	});

	it("selects custom playlists by their plain id (version 1)", () => {
		const result = migrateSettings({
			settingsVersion: 1,
			playlist: "CUSTOM_a",
			playlists: [{ id: "a", name: "A", folder: "A" }],
			myMusicFolderPath: "",
		});
		expect(result.settings.playlist).toBe("a");
		expect(result.settings.playlists).toHaveLength(1);
	});

	it("falls back when My Music had no folder", () => {
		expect(
			migrateSettings({ settingsVersion: 1, playlist: "MY_MUSIC" }).settings
				.playlist
		).toBe("");
		expect(
			migrateSettings({
				settingsVersion: 1,
				playlist: "MY_MUSIC",
				playlists: [{ id: "a", name: "A", folder: "A" }],
			}).settings.playlist
		).toBe("a");
	});

	it("prefers the saved track path over the old track position", () => {
		const result = migrateSettings({
			soundscape: "MY_MUSIC",
			myMusicFolderPath: "Music",
			currentTrackIndex: 3,
			currentTrackPath: "Music/a.mp3",
		});
		expect(result.legacyTrackIndex).toBeUndefined();
		expect(result.settings.currentTrackPath).toBe("Music/a.mp3");
	});

	it("replaces a playlist that no longer exists", () => {
		expect(migrateSettings({ soundscape: "lofi" }).settings.playlist).toBe("");
		expect(
			migrateSettings({
				soundscape: "CUSTOM_gone",
				customSoundscapes: [{ id: "a", name: "A", folder: "A" }],
			}).settings.playlist
		).toBe("a");
	});

	it("gives playlists several folders, a subfolder option and a volume (version 2)", () => {
		const result = migrateSettings({
			settingsVersion: 2,
			playlist: "a",
			playlists: [
				{ id: "a", name: "A", folder: " Music/A " },
				{ id: "b", name: "B", folder: "" },
			],
		});
		expect(result.changed).toBe(true);
		expect(result.settings.playlists).toEqual([
			createPlaylist("a", "A", ["Music/A"]),
			createPlaylist("b", "B", []),
		]);
		expect(result.settings.playlists[0]).not.toHaveProperty("folder");
		expect(result.settings.ambiencePlaylist).toBe("");
		expect(result.settings.fadeDuration).toBe(DEFAULT_SETTINGS.fadeDuration);
	});

	it("repairs out of range or missing values", () => {
		const result = migrateSettings({
			settingsVersion: 3,
			playlist: "a",
			playlists: [
				{ id: "a", name: "A", folders: ["A", 3], volume: 250 },
				null,
				{ name: "no id" },
			],
			volume: -5,
			ambiencePlaylist: "gone",
			ambiencePlaying: true,
			fadeDuration: 99999,
		});
		expect(result.settings.playlists).toEqual([
			{ ...createPlaylist("a", "A", ["A"]), volume: 100 },
		]);
		expect(result.settings.volume).toBe(0);
		expect(result.settings.ambiencePlaylist).toBe("");
		expect(result.settings.ambiencePlaying).toBe(false);
		expect(result.settings.fadeDuration).toBe(5000);
	});

	it("keeps a valid ambience", () => {
		const result = migrateSettings({
			...DEFAULT_SETTINGS,
			playlist: "a",
			playlists: [createPlaylist("a", "A", ["A"]), createPlaylist("b", "B", ["B"])],
			ambiencePlaylist: "b",
			ambiencePlaying: true,
		});
		expect(result.settings.ambiencePlaylist).toBe("b");
		expect(result.settings.ambiencePlaying).toBe(true);
	});

	it("leaves current settings alone", () => {
		const settings = {
			...DEFAULT_SETTINGS,
			playlist: "a",
			playlists: [{ ...createPlaylist("a", "A", ["A"]), includeSubfolders: false, volume: 40 }],
			ambiencePlaylist: "a",
			ambienceVolume: 30,
			fadeDuration: 0,
		};
		const result = migrateSettings(settings);
		expect(result.settings).toEqual(settings);
		expect(result.changed).toBe(false);
	});
});

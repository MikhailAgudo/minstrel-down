import { describe, expect, it } from "vitest";
import {
	DEFAULT_SETTINGS,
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
			playlist: "CUSTOM_tavern",
			playlists: [
				{ id: "tavern", name: "Tavern", folder: "Music/Tavern" },
			],
			shuffle: false,
			myMusicFolderPath: "Music",
			volume: 60,
		});
		expect(result.settings).not.toHaveProperty("myMusicIndex");
		expect(result.settings).not.toHaveProperty("reindexFrequency");
	});

	it("prefers the saved track path over the old track position", () => {
		const result = migrateSettings({
			soundscape: "MY_MUSIC",
			currentTrackIndex: 3,
			currentTrackPath: "Music/a.mp3",
		});
		expect(result.legacyTrackIndex).toBeUndefined();
		expect(result.settings.currentTrackPath).toBe("Music/a.mp3");
	});

	it("replaces a playlist that no longer exists", () => {
		expect(migrateSettings({ soundscape: "lofi" }).settings.playlist).toBe(
			"MY_MUSIC"
		);
		expect(
			migrateSettings({
				soundscape: "CUSTOM_gone",
				customSoundscapes: [{ id: "a", name: "A", folder: "A" }],
			}).settings.playlist
		).toBe("CUSTOM_a");
	});

	it("leaves current settings alone", () => {
		const settings = {
			...DEFAULT_SETTINGS,
			playlist: "CUSTOM_a",
			playlists: [{ id: "a", name: "A", folder: "A" }],
		};
		const result = migrateSettings(settings);
		expect(result.settings).toEqual(settings);
		expect(result.changed).toBe(false);
	});
});

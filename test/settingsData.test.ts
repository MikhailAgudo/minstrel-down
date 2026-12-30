import { describe, expect, it } from "vitest";
import { createCategory, getMusicPlaylistId } from "src/Categories";
import { createPlaylist } from "src/Playlists";
import {
	DEFAULT_SETTINGS,
	MY_MUSIC_PLAYLIST_ID,
	SETTINGS_VERSION,
	migrateSettings,
} from "src/Settings/settingsData";
import { Playlist } from "src/Types/Interfaces";

/** The default categories, with these fields changed */
const makeCategories = (music = {}, ambience = {}) => [
	{ ...createCategory("music", "Music"), ...music },
	{ ...createCategory("ambience", "Ambience"), ...ambience },
];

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
			currentTrackIndex: 0,
			volume: 60,
		});

		expect(result.changed).toBe(true);
		expect(result.legacyIndex).toEqual([song]);
		expect(result.settings).toEqual({
			...DEFAULT_SETTINGS,
			settingsVersion: SETTINGS_VERSION,
			currentTrackPath: "Music/a.mp3",
			categories: makeCategories(
				{ playlist: "tavern", playing: true },
				{ volume: 83 }
			),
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
		expect(getMusicPlaylistId(result.settings)).toBe(MY_MUSIC_PLAYLIST_ID);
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
		expect(getMusicPlaylistId(result.settings)).toBe("a");
		expect(result.settings.playlists).toHaveLength(1);
	});

	it("falls back when My Music had no folder", () => {
		expect(
			getMusicPlaylistId(
				migrateSettings({ settingsVersion: 1, playlist: "MY_MUSIC" }).settings
			)
		).toBe("");
		expect(
			getMusicPlaylistId(
				migrateSettings({
					settingsVersion: 1,
					playlist: "MY_MUSIC",
					playlists: [{ id: "a", name: "A", folder: "A" }],
				}).settings
			)
		).toBe("a");
	});

	it("prefers the saved track path over the old track position", () => {
		const result = migrateSettings({
			soundscape: "MY_MUSIC",
			myMusicFolderPath: "Music",
			currentTrackIndex: 3,
			currentTrackPath: "Music/a.mp3",
		});
		expect(result.settings.currentTrackPath).toBe("Music/a.mp3");
	});

	it("replaces a playlist that no longer exists", () => {
		expect(
			getMusicPlaylistId(migrateSettings({ soundscape: "lofi" }).settings)
		).toBe("");
		expect(
			getMusicPlaylistId(
				migrateSettings({
					soundscape: "CUSTOM_gone",
					customSoundscapes: [{ id: "a", name: "A", folder: "A" }],
				}).settings
			)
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
		expect(result.settings.fadeDuration).toBe(DEFAULT_SETTINGS.fadeDuration);
	});

	describe("from one ambience to categories (version 3)", () => {
		const version3 = {
			settingsVersion: 3,
			playlist: "tavern",
			playlists: ["tavern", "rain", "battle"].map((id) => {
				const playlist: Partial<Playlist> = createPlaylist(id, id, [id]);
				delete playlist.category;
				return playlist;
			}),
			volume: 40,
			ambiencePlaylist: "rain",
			ambienceVolume: 80,
			ambiencePlaying: true,
		};

		it("moves the ambience playlist to Ambience and the others to Music", () => {
			const { settings, changed } = migrateSettings(version3);
			expect(changed).toBe(true);
			expect(settings.playlists).toEqual([
				createPlaylist("tavern", "tavern", ["tavern"], "music"),
				createPlaylist("rain", "rain", ["rain"], "ambience"),
				createPlaylist("battle", "battle", ["battle"], "music"),
			]);
			["playlist", "ambiencePlaylist", "ambienceVolume", "ambiencePlaying"].forEach(
				(key) => expect(settings).not.toHaveProperty(key)
			);
		});

		it("keeps both as loud as they were, under one master volume", () => {
			const { settings } = migrateSettings(version3);
			expect(settings.volume).toBe(80);
			expect(settings.categories).toEqual(
				makeCategories(
					{ playlist: "tavern", volume: 50, playing: true },
					{ playlist: "rain", volume: 100, playing: true }
				)
			);
		});

		it("keeps the music's volume when there was no ambience", () => {
			const { settings } = migrateSettings({ ...version3, ambiencePlaylist: "" });
			expect(settings.volume).toBe(40);
			expect(settings.categories).toEqual(
				makeCategories({ playlist: "tavern", playing: true })
			);
		});

		it("leaves a playlist used for both in Music", () => {
			const { settings } = migrateSettings({
				...version3,
				ambiencePlaylist: "tavern",
			});
			expect(settings.categories).toEqual(
				makeCategories({ playlist: "tavern", playing: true })
			);
			expect(settings.playlists.map(({ category }) => category)).toEqual([
				"music",
				"music",
				"music",
			]);
		});

		it("handles both volumes being 0", () => {
			const { settings } = migrateSettings({
				...version3,
				volume: 0,
				ambienceVolume: 0,
			});
			expect(settings.volume).toBe(0);
			expect(settings.categories.map(({ volume }) => volume)).toEqual([
				100, 100,
			]);
		});
	});

	it("repairs out of range or missing values", () => {
		const result = migrateSettings({
			settingsVersion: SETTINGS_VERSION,
			categories: [
				{ id: "weather", playlist: "gone", volume: 500, playing: true },
				{ id: "weather", name: "Twice" },
				null,
				{ name: "no id" },
			],
			playlists: [
				{ id: "a", name: "A", folders: ["A", 3], songs: ["a.mp3", null], volume: 250 },
				{ id: "b", name: "B", folders: ["B"], category: "gone" },
				null,
				{ name: "no id" },
			],
			volume: -5,
			fadeDuration: 99999,
		});
		expect(result.settings.categories).toEqual([
			// The music always exists, comes first, and has a playlist selected
			{ ...createCategory("music", "Music"), playlist: "a" },
			createCategory("weather", ""),
		]);
		expect(result.settings.playlists).toEqual([
			{ ...createPlaylist("a", "A", ["A"]), songs: ["a.mp3"] },
			// Saved before playlists could have single songs
			createPlaylist("b", "B", ["B"]),
		]);
		expect(result.settings.volume).toBe(0);
		expect(result.settings.fadeDuration).toBe(5000);
	});

	it("repairs scenes", () => {
		const { settings } = migrateSettings({
			settingsVersion: SETTINGS_VERSION,
			categories: makeCategories(),
			playlists: [createPlaylist("tavern", "Tavern", ["Tavern"])],
			scenes: [
				{
					id: "s1",
					name: "Tavern",
					categories: {
						music: { playlist: "tavern", volume: 300 },
						// Plays a playlist of another category
						ambience: { playlist: "tavern", volume: 20 },
						gone: { playlist: "x", volume: 20 },
					},
				},
				{ id: "s2", categories: { music: { playlist: null } } },
				"nonsense",
			],
			activeScene: "gone",
		});
		expect(settings.scenes).toEqual([
			{
				id: "s1",
				name: "Tavern",
				categories: {
					music: { playlist: "tavern", volume: 100 },
					ambience: { playlist: "", volume: 20 },
				},
			},
			{
				id: "s2",
				name: "",
				categories: { music: { playlist: null, volume: 100 } },
			},
		]);
		expect(settings.activeScene).toBe("");
	});

	it("doesn't select a playlist of another category", () => {
		const { settings } = migrateSettings({
			settingsVersion: SETTINGS_VERSION,
			categories: makeCategories({ playlist: "rain" }, { playlist: "tavern" }),
			playlists: [
				createPlaylist("rain", "Rain", ["Rain"], "ambience"),
				createPlaylist("tavern", "Tavern", ["Tavern"]),
			],
		});
		expect(settings.categories.map(({ playlist }) => playlist)).toEqual([
			"tavern",
			"",
		]);
	});

	it("leaves current settings alone", () => {
		const settings = {
			...DEFAULT_SETTINGS,
			categories: [
				...makeCategories({ playlist: "a", volume: 60 }),
				{
					...createCategory("weather", "Weather"),
					playlist: "b",
					volume: 30,
					playing: true,
				},
			],
			playlists: [
				{
					...createPlaylist("a", "A", ["A"]),
					includeSubfolders: false,
					volume: 40,
				},
				createPlaylist("b", "B", ["B"], "weather"),
			],
			scenes: [
				{
					id: "s",
					name: "S",
					categories: { weather: { playlist: "b", volume: 10 } },
				},
			],
			activeScene: "s",
			fadeDuration: 0,
		};
		const result = migrateSettings(settings);
		expect(result.settings).toEqual(settings);
		expect(result.changed).toBe(false);
	});

	it("never shares the default categories between installs", () => {
		migrateSettings(null).settings.categories[0].volume = 1;
		expect(DEFAULT_SETTINGS.categories[0].volume).toBe(100);
	});
});

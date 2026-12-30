import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FakeAudio from "./fakeAudio";
import { Notice, Platform, TFile } from "./obsidianMock";
import type Library from "src/Library/Library";
import Player from "src/Player/Player";
import { LocalMusicFile } from "src/Types/Interfaces";
import Store from "src/Utils/Store";

const FADE = 1000;

const song = (fullPath: string): LocalMusicFile => ({
	fullPath,
	fileName: fullPath,
	title: fullPath,
	artist: undefined,
	album: undefined,
	duration: 100,
});

const makePlayer = (
	paths: string[],
	{ fade = 0, loopSingleTrack = false, missing = [] as string[] } = {}
) => {
	FakeAudio.all = [];
	const tracks = new Store(paths.map(song));
	const volume = { value: 0.5 };
	const app = {
		vault: {
			getAbstractFileByPath: (path: string) =>
				missing.includes(path) ? null : new TFile(path),
			getResourcePath: (file: TFile) => file.path,
		},
	};
	const player = new Player({
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		app: app as any,
		library: { tracks } as unknown as Library,
		isShuffled: () => false,
		getVolume: () => volume.value,
		getFadeDuration: () => fade,
		loopSingleTrack,
	});
	player.load();
	/** What the user sees each time it changes, such as "playing a.mp3" */
	const shown: string[] = [];
	player.status.subscribe(({ currentTrack }) => {
		const text = `${player.isPlaying ? "playing" : "paused"} ${currentTrack?.title}`;
		if (shown[shown.length - 1] !== text) {
			shown.push(text);
		}
	});
	return { player, tracks, volume, shown };
};

/** The element with the latest track */
const current = () => FakeAudio.all[FakeAudio.all.length - 1];

/** The files that are playing, and how loud */
const heard = () =>
	Object.fromEntries(
		FakeAudio.all
			.filter(({ paused }) => !paused)
			.map(({ src, volume }) => [src, Number(volume.toFixed(2))])
	);

const wait = (duration = 10) => vi.advanceTimersByTimeAsync(duration);

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal("Audio", FakeAudio);
	vi.spyOn(console, "warn").mockImplementation(() => {});
	Notice.messages = [];
	FakeAudio.reset();
	Platform.isIosApp = false;
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("Player", () => {
	it("plays one track after the other, without showing it as paused in between", async () => {
		const { player, shown } = makePlayer(["a.mp3", "b.mp3"]);
		player.startPlaylist(true);
		await wait();
		current().finish();
		await wait();
		expect(current().src).toBe("b.mp3");
		expect(current().paused).toBe(false);
		expect(shown).toEqual(["playing a.mp3", "playing b.mp3"]);
	});

	it("crosses over to the picked track", async () => {
		const { player } = makePlayer(["a.mp3", "b.mp3"], { fade: FADE });
		player.startPlaylist(true);
		await wait(FADE + 50);
		expect(heard()).toEqual({ "a.mp3": 0.5 });

		player.next();
		expect(player.currentTrackPath).toBe("b.mp3");
		expect(player.currentTime).toBe(0);
		await wait(FADE / 2);
		// Both at the same volume, and together as loud as one
		expect(heard()["a.mp3"]).toBeCloseTo(0.35, 1);
		expect(heard()["b.mp3"]).toBeCloseTo(0.35, 1);
		await wait(FADE);
		expect(heard()).toEqual({ "b.mp3": 0.5 });
		// The previous track is unloaded
		expect(FakeAudio.all.map(({ src }) => src)).toEqual(["", "b.mp3"]);
	});

	it("fades in a file that takes a while to load once it's there", async () => {
		const { player } = makePlayer(["a.mp3", "b.mp3"], { fade: FADE });
		player.startPlaylist(true);
		await wait(FADE + 50);
		FakeAudio.loadTime = 2 * FADE;
		player.next();
		await wait(2 * FADE - 50);
		expect(heard()).toEqual({ "b.mp3": 0 });
		await wait(FADE / 2);
		expect(heard()["b.mp3"]).toBeCloseTo(0.35, 1);
		await wait(FADE);
		expect(heard()).toEqual({ "b.mp3": 0.5 });
	});

	it("doesn't keep all tracks playing when skipping through many", async () => {
		const paths = Array.from({ length: 20 }, (_, index) => `${index}.mp3`);
		const { player } = makePlayer(paths, { fade: FADE });
		player.startPlaylist(true);
		await wait(FADE + 50);
		for (let count = 0; count < 12; count++) {
			player.next();
			await wait(FADE / 10);
		}
		expect(Object.keys(heard()).length).toBeLessThan(4);
		await wait(FADE + 50);
		expect(heard()).toEqual({ "12.mp3": 0.5 });
	});

	it("is silent at once when muted while crossing over", async () => {
		const { player, volume } = makePlayer(["a.mp3", "b.mp3"], { fade: FADE });
		player.startPlaylist(true);
		await wait(FADE + 50);
		player.next();
		await wait(FADE / 2);
		volume.value = 0;
		player.updateVolume();
		await wait(30);
		expect(heard()).toEqual({ "b.mp3": 0 });

		volume.value = 0.5;
		player.updateVolume();
		await wait(FADE);
		expect(heard()).toEqual({ "b.mp3": 0.5 });
	});

	it("goes straight to the next track on iOS, where the volume can't change", async () => {
		Platform.isIosApp = true;
		const { player } = makePlayer(["a.mp3", "b.mp3"], { fade: FADE });
		player.startPlaylist(true);
		await wait();
		player.next();
		await wait();
		expect(heard()).toEqual({ "b.mp3": 0.5 });
	});

	describe("when the song ends during a fade", () => {
		const startFading = async (action: (player: Player) => void) => {
			const { player } = makePlayer(["a.mp3", "b.mp3", "c.mp3"], {
				fade: FADE,
			});
			player.startPlaylist(true);
			await wait(FADE + 50);
			const audio = current();
			action(player);
			await wait(FADE / 2);
			audio.finish();
			await wait(3 * FADE);
			return player;
		};

		it("still plays the picked track", async () => {
			const player = await startFading((player) => player.playTrack("c.mp3"));
			expect(player.currentTrackPath).toBe("c.mp3");
			expect(heard()).toEqual({ "c.mp3": 0.5 });
		});

		it("still pauses", async () => {
			const player = await startFading((player) => player.pause());
			expect(player.isPlaying).toBe(false);
			expect(heard()).toEqual({});
		});

		it("still stops", async () => {
			const player = await startFading((player) => player.stop());
			expect(player.isPlaying).toBe(false);
			expect(FakeAudio.all.map(({ src }) => src)).toEqual(["", ""]);
		});
	});

	it("follows pause and play pressed while crossing over", async () => {
		const { player } = makePlayer(["a.mp3", "b.mp3"], { fade: FADE });
		player.startPlaylist(true);
		await wait(FADE + 50);

		player.next();
		await wait(FADE / 2);
		player.pause();
		expect(player.isPlaying).toBe(false);
		await wait(FADE);
		expect(heard()).toEqual({});
		expect(current().src).toBe("b.mp3");

		player.play();
		await wait(FADE + 50);
		expect(heard()).toEqual({ "b.mp3": 0.5 });
	});

	it("says when it's silent after stopping, also while crossing over", async () => {
		const { player } = makePlayer(["a.mp3", "b.mp3"], { fade: FADE });
		player.startPlaylist(true);
		await wait(FADE + 50);
		player.next();
		await wait(FADE / 4);
		const stopped = vi.fn();
		player.stop().then(stopped);
		await wait(FADE / 2);
		expect(heard()).toHaveProperty("a.mp3");
		expect(stopped).not.toHaveBeenCalled();
		await wait(FADE / 2);
		expect(heard()).toEqual({});
		expect(stopped).toHaveBeenCalled();
	});

	it("fades back in when play is pressed while fading out to pause", async () => {
		const { player } = makePlayer(["a.mp3"], { fade: FADE });
		player.startPlaylist(true);
		await wait(FADE + 50);
		player.pause();
		await wait(FADE / 2);
		player.play();
		await wait(2 * FADE);
		expect(player.isPlaying).toBe(true);
		expect(current().paused).toBe(false);
		expect(current().volume).toBe(0.5);
	});

	it("keeps playing when play directly follows pause without fades", async () => {
		const { player } = makePlayer(["a.mp3"]);
		player.startPlaylist(true);
		await wait();
		player.pause();
		player.play();
		await wait();
		expect(player.isPlaying).toBe(true);
		expect(current().paused).toBe(false);
		expect(current().volume).toBe(0.5);
	});

	it("shows when the system pauses it", async () => {
		const { player } = makePlayer(["a.mp3"]);
		player.startPlaylist(true);
		await wait();
		current().pause();
		await wait();
		expect(player.isPlaying).toBe(false);
	});

	it("skips tracks that can't be played, and stops when none can", async () => {
		FakeAudio.broken = new Set(["a.mp3"]);
		const { player } = makePlayer(["a.mp3", "gone.mp3", "c.mp3"], {
			missing: ["gone.mp3"],
		});
		player.startPlaylist(true);
		await wait();
		expect(current().src).toBe("c.mp3");
		expect(player.isPlaying).toBe(true);
		expect(Notice.messages).toHaveLength(2);

		FakeAudio.broken = new Set(["a.mp3", "c.mp3"]);
		player.next();
		await wait();
		expect(player.isPlaying).toBe(false);
	});

	it("doesn't play anything after unloading during a fade", async () => {
		const { player } = makePlayer(["a.mp3", "b.mp3"], { fade: FADE });
		player.startPlaylist(true);
		await wait(FADE + 50);
		player.next();
		player.unload();
		await wait(2 * FADE);
		player.play();
		await wait(2 * FADE);
		expect(heard()).toEqual({});
		expect(FakeAudio.all.map(({ src }) => src)).toEqual(["", ""]);
	});

	describe("restore", () => {
		it("loads the saved track, playing only with autoplay", async () => {
			const { player } = makePlayer(["a.mp3", "b.mp3"]);
			player.restore("b.mp3", false);
			await wait();
			expect(current().src).toBe("b.mp3");
			expect(current().paused).toBe(true);
		});

		it("plays when play was pressed before the playlist was indexed", async () => {
			const { player, tracks } = makePlayer([]);
			player.play();
			expect(player.isPlaying).toBe(false);
			tracks.set([song("a.mp3"), song("b.mp3")]);
			player.restore("b.mp3", false);
			await wait();
			expect(current().src).toBe("b.mp3");
			expect(player.isPlaying).toBe(true);
		});

		it("leaves a track alone that was already picked", async () => {
			const { player } = makePlayer(["a.mp3", "b.mp3"]);
			player.playTrack("b.mp3");
			player.restore("a.mp3", false);
			await wait();
			expect(current().src).toBe("b.mp3");
			expect(player.isPlaying).toBe(true);
		});
	});

	describe("when the playlist changes", () => {
		it("keeps its place when the current file is renamed", async () => {
			const { player, tracks } = makePlayer(["a.mp3", "b.mp3", "c.mp3"]);
			player.playTrack("b.mp3");
			await wait();
			player.renamePath("b.mp3", "bb.mp3");
			tracks.set(["a.mp3", "bb.mp3", "c.mp3"].map(song));
			expect(player.status.get().currentTrack?.title).toBe("bb.mp3");
			expect(current().paused).toBe(false);
			player.next();
			expect(player.currentTrackPath).toBe("c.mp3");
		});

		it("shows new tags, and keeps a track that was removed", async () => {
			const { player, tracks } = makePlayer(["a.mp3", "b.mp3"]);
			player.startPlaylist(true);
			tracks.set([{ ...song("a.mp3"), title: "New title" }]);
			expect(player.status.get().currentTrack?.title).toBe("New title");
			tracks.set([song("b.mp3")]);
			expect(player.status.get().currentTrack?.title).toBe("New title");
			expect(player.isPlaying).toBe(true);
		});

		it("loops a single ambience track until more are added", () => {
			const { player, tracks } = makePlayer(["a.mp3"], {
				loopSingleTrack: true,
			});
			player.startPlaylist(true);
			expect(current().loop).toBe(true);
			tracks.set(["a.mp3", "b.mp3"].map(song));
			expect(current().loop).toBe(false);
		});
	});
});

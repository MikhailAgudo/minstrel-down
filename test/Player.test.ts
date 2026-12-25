import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Notice, TFile } from "./obsidianMock";
import type Library from "src/Library/Library";
import Player from "src/Player/Player";
import { LocalMusicFile } from "src/Types/Interfaces";
import Store from "src/Utils/Store";

const FADE = 1000;

/** The parts of an audio element the player uses. Like in a browser, events arrive after the call. */
class FakeAudio extends EventTarget {
	static last: FakeAudio;
	paused = true;
	ended = false;
	loop = false;
	volume = 1;
	currentTime = 0;
	duration = NaN;
	error: { code: number } | null = null;
	/** Files that fail to load */
	static broken = new Set<string>();
	private attributes = new Map<string, string>();
	private events: ReturnType<typeof setTimeout>[] = [];

	constructor() {
		super();
		FakeAudio.last = this;
	}

	get src() {
		return this.attributes.get("src") ?? "";
	}
	set src(src: string) {
		this.attributes.set("src", src);
		this.load();
		if (FakeAudio.broken.has(src)) {
			this.queue("error", () => (this.error = { code: 4 }));
		} else {
			this.queue("durationchange", () => (this.duration = 100));
		}
	}
	getAttribute(name: string) {
		return this.attributes.get(name) ?? null;
	}
	removeAttribute(name: string) {
		this.attributes.delete(name);
	}
	load() {
		this.events.forEach((event) => clearTimeout(event));
		this.events = [];
		this.paused = true;
		this.ended = false;
		this.error = null;
		this.currentTime = 0;
		this.duration = NaN;
	}
	async play() {
		if (this.paused) {
			this.paused = false;
			this.ended = false;
			this.queue("play");
			this.queue("playing");
		}
	}
	pause() {
		if (!this.paused) {
			this.paused = true;
			this.queue("pause");
		}
	}
	/** The song reaches its end */
	finish() {
		this.paused = true;
		this.ended = true;
		this.dispatchEvent(new Event("pause"));
		this.dispatchEvent(new Event("ended"));
	}
	private queue(type: string, change?: () => void) {
		this.events.push(
			setTimeout(() => {
				change?.();
				this.dispatchEvent(new Event(type));
			}, 0)
		);
	}
}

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
	const tracks = new Store(paths.map(song));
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
		getVolume: () => 0.5,
		getFadeDuration: () => fade,
		loopSingleTrack,
	});
	player.load();
	const audio = FakeAudio.last;
	/** What the user sees each time it changes, such as "playing a.mp3" */
	const shown: string[] = [];
	player.status.subscribe(({ currentTrack }) => {
		const text = `${player.isPlaying ? "playing" : "paused"} ${currentTrack?.title}`;
		if (shown[shown.length - 1] !== text) {
			shown.push(text);
		}
	});
	return { player, tracks, audio, shown };
};

const wait = (duration = 10) => vi.advanceTimersByTimeAsync(duration);

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal("Audio", FakeAudio);
	vi.spyOn(console, "warn").mockImplementation(() => {});
	Notice.messages = [];
	FakeAudio.broken = new Set();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("Player", () => {
	it("plays one track after the other, without showing it as paused in between", async () => {
		const { player, audio, shown } = makePlayer(["a.mp3", "b.mp3"]);
		player.startPlaylist(true);
		await wait();
		audio.finish();
		await wait();
		expect(audio.src).toBe("b.mp3");
		expect(audio.paused).toBe(false);
		expect(shown).toEqual(["playing a.mp3", "playing b.mp3"]);
	});

	it("fades out, then fades the picked track in", async () => {
		const { player, audio } = makePlayer(["a.mp3", "b.mp3"], { fade: FADE });
		player.startPlaylist(true);
		await wait(FADE + 50);
		expect(audio.volume).toBe(0.5);

		player.next();
		expect(player.currentTrackPath).toBe("b.mp3");
		expect(player.currentTime).toBe(0);
		await wait(FADE / 2);
		expect(audio.src).toBe("a.mp3");
		expect(audio.volume).toBeCloseTo(0.25, 1);
		await wait(2 * FADE);
		expect(audio.src).toBe("b.mp3");
		expect(audio.volume).toBe(0.5);
	});

	describe("when the song ends during a fade", () => {
		const startFading = async (action: (player: Player) => void) => {
			const setup = makePlayer(["a.mp3", "b.mp3", "c.mp3"], { fade: FADE });
			setup.player.startPlaylist(true);
			await wait(FADE + 50);
			action(setup.player);
			await wait(FADE / 2);
			setup.audio.finish();
			await wait(3 * FADE);
			return setup;
		};

		it("still plays the picked track", async () => {
			const { audio } = await startFading((player) =>
				player.playTrack("c.mp3")
			);
			expect(audio.src).toBe("c.mp3");
			expect(audio.paused).toBe(false);
		});

		it("still pauses", async () => {
			const { player, audio } = await startFading((player) => player.pause());
			expect(player.isPlaying).toBe(false);
			expect(audio.paused).toBe(true);
		});

		it("still stops", async () => {
			const { player, audio } = await startFading((player) => player.stop());
			expect(player.isPlaying).toBe(false);
			expect(audio.src).toBe("");
		});
	});

	it("follows play and pause pressed while the previous track fades out", async () => {
		const { player, audio } = makePlayer(["a.mp3", "b.mp3"], { fade: FADE });
		player.startPlaylist(true);
		await wait(FADE + 50);

		player.next();
		player.pause();
		expect(player.isPlaying).toBe(false);
		await wait(2 * FADE);
		expect(audio.src).toBe("b.mp3");
		expect(audio.paused).toBe(true);

		player.play();
		await wait(2 * FADE);
		expect(audio.paused).toBe(false);
		expect(audio.volume).toBe(0.5);
	});

	it("fades back in when play is pressed while fading out to pause", async () => {
		const { player, audio } = makePlayer(["a.mp3"], { fade: FADE });
		player.startPlaylist(true);
		await wait(FADE + 50);
		player.pause();
		await wait(FADE / 2);
		player.play();
		await wait(2 * FADE);
		expect(player.isPlaying).toBe(true);
		expect(audio.paused).toBe(false);
		expect(audio.volume).toBe(0.5);
	});

	it("keeps playing when play directly follows pause without fades", async () => {
		const { player, audio } = makePlayer(["a.mp3"]);
		player.startPlaylist(true);
		await wait();
		player.pause();
		player.play();
		await wait();
		expect(player.isPlaying).toBe(true);
		expect(audio.paused).toBe(false);
		expect(audio.volume).toBe(0.5);
	});

	it("shows when the system pauses it", async () => {
		const { player, audio } = makePlayer(["a.mp3"]);
		player.startPlaylist(true);
		await wait();
		audio.pause();
		await wait();
		expect(player.isPlaying).toBe(false);
	});

	it("skips tracks that can't be played, and stops when none can", async () => {
		FakeAudio.broken = new Set(["a.mp3"]);
		const { player, audio } = makePlayer(["a.mp3", "gone.mp3", "c.mp3"], {
			missing: ["gone.mp3"],
		});
		player.startPlaylist(true);
		await wait();
		expect(audio.src).toBe("c.mp3");
		expect(player.isPlaying).toBe(true);
		expect(Notice.messages).toHaveLength(2);

		FakeAudio.broken = new Set(["a.mp3", "c.mp3"]);
		player.next();
		await wait();
		expect(player.isPlaying).toBe(false);
	});

	it("doesn't play anything after unloading during a fade", async () => {
		const { player, audio } = makePlayer(["a.mp3", "b.mp3"], { fade: FADE });
		player.startPlaylist(true);
		await wait(FADE + 50);
		player.next();
		player.unload();
		await wait(2 * FADE);
		player.play();
		await wait(2 * FADE);
		expect(audio.paused).toBe(true);
		expect(audio.src).toBe("");
	});

	describe("restore", () => {
		it("loads the saved track, playing only with autoplay", async () => {
			const { player, audio } = makePlayer(["a.mp3", "b.mp3"]);
			player.restore("b.mp3", false);
			await wait();
			expect(audio.src).toBe("b.mp3");
			expect(audio.paused).toBe(true);
		});

		it("plays when play was pressed before the playlist was indexed", async () => {
			const { player, tracks, audio } = makePlayer([]);
			player.play();
			expect(player.isPlaying).toBe(false);
			tracks.set([song("a.mp3"), song("b.mp3")]);
			player.restore("b.mp3", false);
			await wait();
			expect(audio.src).toBe("b.mp3");
			expect(player.isPlaying).toBe(true);
		});

		it("leaves a track alone that was already picked", async () => {
			const { player, audio } = makePlayer(["a.mp3", "b.mp3"]);
			player.playTrack("b.mp3");
			player.restore("a.mp3", false);
			await wait();
			expect(audio.src).toBe("b.mp3");
			expect(player.isPlaying).toBe(true);
		});
	});

	describe("when the playlist changes", () => {
		it("keeps its place when the current file is renamed", async () => {
			const { player, tracks, audio } = makePlayer(["a.mp3", "b.mp3", "c.mp3"]);
			player.playTrack("b.mp3");
			await wait();
			player.renamePath("b.mp3", "bb.mp3");
			tracks.set(["a.mp3", "bb.mp3", "c.mp3"].map(song));
			expect(player.status.get().currentTrack?.title).toBe("bb.mp3");
			expect(audio.paused).toBe(false);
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
			const { player, tracks, audio } = makePlayer(["a.mp3"], {
				loopSingleTrack: true,
			});
			player.startPlaylist(true);
			expect(audio.loop).toBe(true);
			tracks.set(["a.mp3", "b.mp3"].map(song));
			expect(audio.loop).toBe(false);
		});
	});
});

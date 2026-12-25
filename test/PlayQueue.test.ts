import { describe, expect, it } from "vitest";
import PlayQueue from "src/Player/PlayQueue";

const makeTracks = (count: number) =>
	Array.from({ length: count }, (_, index) => `Music/${index}.mp3`);

/** A seeded random number generator, so failures can be reproduced */
const seededRandom = (seed: number) => () => {
	seed = (seed * 1664525 + 1013904223) % 4294967296;
	return seed / 4294967296;
};

const playShuffled = (queue: PlayQueue, tracks: string[], count: number) => {
	const played = [queue.first(tracks, true) as string];
	while (played.length < count) {
		played.push(
			queue.next(tracks, played[played.length - 1], true) as string
		);
	}
	return played;
};

describe("PlayQueue without shuffle", () => {
	it("plays in order and wraps around", () => {
		const queue = new PlayQueue();
		const tracks = makeTracks(3);
		expect(queue.first(tracks, false)).toBe(tracks[0]);
		expect(queue.next(tracks, tracks[0], false)).toBe(tracks[1]);
		expect(queue.next(tracks, tracks[2], false)).toBe(tracks[0]);
		expect(queue.previous(tracks, tracks[0], false)).toBe(tracks[2]);
		expect(queue.previous(tracks, tracks[2], false)).toBe(tracks[1]);
	});

	it("starts from the top when the current track was removed", () => {
		const queue = new PlayQueue();
		const tracks = makeTracks(3);
		expect(queue.next(tracks, "Music/gone.mp3", false)).toBe(tracks[0]);
	});

	it("returns nothing for an empty playlist", () => {
		const queue = new PlayQueue();
		expect(queue.first([], false)).toBeUndefined();
		expect(queue.next([], undefined, true)).toBeUndefined();
		expect(queue.previous([], undefined, true)).toBeUndefined();
	});
});

describe("PlayQueue with shuffle", () => {
	it("plays every track once before repeating any", () => {
		const tracks = makeTracks(25);
		const played = playShuffled(
			new PlayQueue(seededRandom(1)),
			tracks,
			25
		);
		expect(new Set(played).size).toBe(25);
	});

	it("never repeats a track within 10 songs (or half a short playlist), across rounds", () => {
		for (const count of [2, 5, 11, 12, 20, 30]) {
			for (let seed = 1; seed <= 20; seed++) {
				const tracks = makeTracks(count);
				const played = playShuffled(
					new PlayQueue(seededRandom(seed)),
					tracks,
					count * 4
				);
				const window = Math.min(10, Math.floor(count / 2));
				played.forEach((track, index) => {
					const recent = played.slice(
						Math.max(0, index - window),
						index
					);
					expect(recent).not.toContain(track);
				});
			}
		}
	});

	it("plays short playlists in a different order each round", () => {
		for (const count of [4, 8, 11]) {
			const played = playShuffled(
				new PlayQueue(seededRandom(2)),
				makeTracks(count),
				count * 10
			);
			const rounds = Array.from({ length: 10 }, (_, round) =>
				played.slice(round * count, (round + 1) * count).join()
			);
			expect(new Set(rounds).size).toBeGreaterThan(5);
			// Still every track once per round
			rounds.forEach((round) =>
				expect(new Set(round.split(",")).size).toBe(count)
			);
		}
	});

	it("plays tracks added during a round before repeating any", () => {
		const tracks = makeTracks(30);
		const queue = new PlayQueue(seededRandom(4));
		const played = playShuffled(queue, tracks, 5);
		const more = [...tracks, "Music/new.mp3"];
		while (played.length < more.length) {
			played.push(
				queue.next(more, played[played.length - 1], true) as string
			);
		}
		expect(new Set(played).size).toBe(more.length);
	});

	it("keeps renamed tracks in the history and the round", () => {
		const tracks = makeTracks(20);
		const queue = new PlayQueue(seededRandom(6));
		const played = playShuffled(queue, tracks, 3);
		queue.renamePath("Music", "Songs");
		const renamed = tracks.map((track) => track.replace("Music", "Songs"));
		const songs = played.map((track) => track.replace("Music", "Songs"));

		expect(queue.previous(renamed, songs[2], true)).toBe(songs[1]);
		expect(queue.next(renamed, songs[1], true)).toBe(songs[2]);
		while (songs.length < renamed.length) {
			songs.push(
				queue.next(renamed, songs[songs.length - 1], true) as string
			);
		}
		expect(new Set(songs).size).toBe(renamed.length);
	});

	it("doesn't always start a playlist with the same track", () => {
		const tracks = makeTracks(20);
		const queue = new PlayQueue(seededRandom(7));
		const firsts = new Set(
			Array.from({ length: 20 }, () => queue.first(tracks, true))
		);
		expect(firsts.size).toBeGreaterThan(1);
	});

	it("goes back and forward through what was played", () => {
		const tracks = makeTracks(20);
		const queue = new PlayQueue(seededRandom(3));
		const played = playShuffled(queue, tracks, 4);

		expect(queue.previous(tracks, played[3], true)).toBe(played[2]);
		expect(queue.previous(tracks, played[2], true)).toBe(played[1]);
		expect(queue.next(tracks, played[1], true)).toBe(played[2]);
		expect(queue.next(tracks, played[2], true)).toBe(played[3]);
	});

	it("has nothing before the first track", () => {
		const tracks = makeTracks(5);
		const queue = new PlayQueue(seededRandom(3));
		const first = queue.first(tracks, true);
		expect(queue.previous(tracks, first, true)).toBeUndefined();
	});

	it("skips history entries that were removed from the playlist", () => {
		const tracks = makeTracks(20);
		const queue = new PlayQueue(seededRandom(5));
		const played = playShuffled(queue, tracks, 3);
		const remaining = tracks.filter((track) => track !== played[1]);
		expect(queue.previous(remaining, played[2], true)).toBe(played[0]);
	});

	it("picking a track replaces the forward history", () => {
		const tracks = makeTracks(20);
		const queue = new PlayQueue(seededRandom(9));
		const played = playShuffled(queue, tracks, 3);
		queue.previous(tracks, played[2], true);
		queue.recordPlayed(tracks[19]);
		expect(queue.previous(tracks, tracks[19], true)).toBe(played[1]);
		expect(queue.next(tracks, played[1], true)).toBe(tracks[19]);
	});

	it("only draws tracks that are still in the playlist", () => {
		const tracks = makeTracks(10);
		const queue = new PlayQueue(seededRandom(11));
		queue.first(tracks, true);
		const smaller = tracks.slice(0, 3);
		for (let i = 0; i < 10; i++) {
			expect(smaller).toContain(queue.next(smaller, undefined, true));
		}
	});
});

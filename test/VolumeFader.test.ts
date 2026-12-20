import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import VolumeFader from "src/Player/VolumeFader";

describe("VolumeFader", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("fades to the target over the duration", async () => {
		const audio = { volume: 1 };
		const fader = new VolumeFader(audio);
		const done = fader.fadeTo(() => 0, 500);

		expect(fader.isFading).toBe(true);
		await vi.advanceTimersByTimeAsync(250);
		expect(audio.volume).toBeGreaterThan(0.3);
		expect(audio.volume).toBeLessThan(0.7);

		await vi.advanceTimersByTimeAsync(300);
		await expect(done).resolves.toBe(true);
		expect(audio.volume).toBe(0);
		expect(fader.isFading).toBe(false);
	});

	it("sets the volume at once without a duration", async () => {
		const audio = { volume: 0.2 };
		await expect(new VolumeFader(audio).fadeTo(() => 2, 0)).resolves.toBe(true);
		expect(audio.volume).toBe(1);
	});

	it("follows a target that changes during the fade", async () => {
		const audio = { volume: 0 };
		let target = 1;
		const fader = new VolumeFader(audio);
		const done = fader.fadeTo(() => target, 200);
		await vi.advanceTimersByTimeAsync(100);
		target = 0.5;
		await vi.advanceTimersByTimeAsync(150);
		await done;
		expect(audio.volume).toBe(0.5);
	});

	it("reports a fade that was interrupted", async () => {
		const audio = { volume: 1 };
		const fader = new VolumeFader(audio);
		const first = fader.fadeTo(() => 0, 500);
		await vi.advanceTimersByTimeAsync(100);
		const second = fader.fadeTo(() => 1, 100);

		await expect(first).resolves.toBe(false);
		await vi.advanceTimersByTimeAsync(150);
		await expect(second).resolves.toBe(true);
		expect(audio.volume).toBe(1);

		const third = fader.fadeTo(() => 0, 100);
		fader.cancel();
		await expect(third).resolves.toBe(false);
	});
});

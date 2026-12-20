import React from "react";
import usePlugin from "../../Hooks/usePlugin";
import useStore from "../../Hooks/useStore";
import secondsToMinutesAndSeconds from "../../Utils/secondsToMinutesAndSeconds";

/**
 * The playback position updates several times a second, so only these small components subscribe to it,
 * keeping the rest of the view from re-rendering.
 */
const useCurrentTime = () => {
	const plugin = usePlugin();
	return useStore(plugin.player.playbackTime).currentTime;
};

export const ElapsedTime = () => {
	const currentTime = useCurrentTime();
	return <>{secondsToMinutesAndSeconds(currentTime)}</>;
};

export const RemainingTime = ({ duration }: { duration: number }) => {
	const currentTime = useCurrentTime();
	return (
		<>-{secondsToMinutesAndSeconds(Math.max(duration - currentTime, 0))}</>
	);
};

export const SeekBar = ({ duration }: { duration: number }) => {
	const plugin = usePlugin();
	const currentTime = useCurrentTime();

	return (
		<input
			type="range"
			min="0"
			max="100"
			step="0.1"
			aria-label="Seek"
			value={duration > 0 ? (currentTime / duration) * 100 : 0}
			onChange={(e) =>
				plugin.player.seekToFraction(parseFloat(e.target.value) / 100)
			}
			className="minstrel-songlist-middle-seekbar"
		/>
	);
};

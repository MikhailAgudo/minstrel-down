import React from "react";
import { useObsidianPluginContext } from "../../Context/ObsidianPluginContext";
import usePlaybackTime from "../../Hooks/usePlaybackTime";
import secondsToMinutesAndSeconds from "../../Utils/secondsToMinutesAndSeconds";

export const ElapsedTime = () => {
	const currentTime = usePlaybackTime();
	return <>{secondsToMinutesAndSeconds(currentTime)}</>;
};

export const RemainingTime = ({ duration }: { duration: number }) => {
	const currentTime = usePlaybackTime();
	return (
		<>-{secondsToMinutesAndSeconds(Math.max(duration - currentTime, 0))}</>
	);
};

export const SeekBar = ({ duration }: { duration: number }) => {
	const { plugin } = useObsidianPluginContext();
	const currentTime = usePlaybackTime();

	return (
		<input
			type="range"
			min="0"
			max="100"
			step="0.1"
			value={duration > 0 ? (currentTime / duration) * 100 : 0}
			onChange={(e) =>
				plugin?.seekToFraction(parseFloat(e.target.value) / 100)
			}
			className="soundscapesmymusic-middle-seekbar"
		/>
	);
};

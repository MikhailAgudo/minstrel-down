import { useEffect, useState } from "react";
import { useObsidianPluginContext } from "../Context/ObsidianPluginContext";
import { PlaybackTime } from "src/Types/Interfaces";

/**
 * The current playback position, in seconds. It updates several times a second, so only the components
 * that show it should use this hook, keeping the rest of the view from re-rendering.
 */
const usePlaybackTime = (): number => {
	const { plugin } = useObsidianPluginContext();
	const observable = plugin?.playbackTimeObservable;
	const [playbackTime, setPlaybackTime] = useState<PlaybackTime>(
		observable?.getValue() ?? {}
	);

	useEffect(() => {
		const unsubscribe = observable?.onChange(setPlaybackTime);
		return () => {
			unsubscribe?.();
		};
	}, [observable]);

	return playbackTime.currentTime || 0;
};

export default usePlaybackTime;

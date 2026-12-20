import React, { memo, useEffect, useState } from "react";
import { useObsidianPluginContext } from "../../Context/ObsidianPluginContext";
import Icon from "../Icon/Icon";
import Header from "../Header/Header";
import secondsToMinutesAndSeconds from "../../Utils/secondsToMinutesAndSeconds";
import { LocalMusicFile, LocalPlayerState } from "src/Types/Interfaces";
import { PLAYER_STATE } from "src/Types/Enums";
import { SoundscapesPluginSettings } from "src/Settings/Settings";

/**
 * One song in the list. Memoized so that settings changes (such as dragging the volume slider) and track
 * changes only re-render the rows whose props changed, not every row of a large library.
 */
const SongRow = memo(
	({
		song,
		playerState,
	}: {
		song: LocalMusicFile;
		playerState: PLAYER_STATE | undefined;
	}) => {
		const { plugin } = useObsidianPluginContext();

		return (
			<tr onDoubleClick={() => plugin?.changeMyMusicTrack(song.fullPath)}>
				<td>
					{playerState === PLAYER_STATE.PLAYING && (
						<Icon name="volume-2" />
					)}
					{playerState === PLAYER_STATE.PAUSED && (
						<Icon name="volume" />
					)}
				</td>
				<td>{song.title}</td>
				<td>{song.artist}</td>
				<td>{song.album}</td>
				<td>{secondsToMinutesAndSeconds(song.duration || 0)}</td>
			</tr>
		);
	}
);

const App = () => {
	const { settingsObservable, localPlayerStateObservable, plugin } =
		useObsidianPluginContext();
	const [settings, setSettings] = useState<SoundscapesPluginSettings>(
		settingsObservable?.getValue()
	);
	const [localPlayerState, setLocalPlayerState] = useState<LocalPlayerState>(
		localPlayerStateObservable?.getValue()
	);

	/**
	 * Subscribe to settings from Obsidian
	 */
	useEffect(() => {
		const unsubscribe = settingsObservable?.onChange(
			(newSettings: SoundscapesPluginSettings) => {
				setSettings(newSettings);
			}
		);

		return () => {
			unsubscribe?.();
		};
	}, [setSettings]);

	/**
	 * Subscribe to local player state from Obsidian
	 */
	useEffect(() => {
		const unsubscribe = localPlayerStateObservable?.onChange(
			(newState: LocalPlayerState) => {
				// The song list only shows which track is playing. Skip other updates (such as the
				// duration being reported) so the table isn't re-rendered for nothing.
				setLocalPlayerState((previousState) =>
					previousState.currentTrack === newState.currentTrack &&
					previousState.playerState === newState.playerState
						? previousState
						: newState
				);
			}
		);

		return () => {
			unsubscribe?.();
		};
	}, [setLocalPlayerState]);

	return (
		<>
			<Header />
			<div className="soundscapesmymusic-musiclist">
				<table className="soundscapesmymusic-musiclist-table">
					<thead>
						<tr>
							<th></th>
							<th>Title</th>
							<th>Artist</th>
							<th>Album</th>
							<th>Time</th>
						</tr>
					</thead>
					<tbody>
						{settings.myMusicIndex.map((song) => (
							<SongRow
								key={song.fullPath}
								song={song}
								playerState={
									localPlayerState.currentTrack?.fullPath ===
									song.fullPath
										? localPlayerState.playerState
										: undefined
								}
							/>
						))}
					</tbody>
				</table>
			</div>
		</>
	);
};

export default App;

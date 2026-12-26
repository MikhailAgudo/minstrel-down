import React, { memo } from "react";
import Icon from "../Icon/Icon";
import Header from "../Header/Header";
import secondsToMinutesAndSeconds from "../../Utils/secondsToMinutesAndSeconds";
import { LocalMusicFile } from "src/Types/Interfaces";
import { PLAYER_STATE } from "src/Types/Enums";
import usePlugin from "../../Hooks/usePlugin";
import useStore from "../../Hooks/useStore";
import { getMusicPlaylistId } from "src/Categories";
import { findPlaylist } from "src/Playlists";

/**
 * One song in the list. Memoized so that player updates (such as a track change) only re-render the rows
 * whose props changed, not every row of a large library.
 */
const SongRow = memo(
	({
		song,
		playerState,
	}: {
		song: LocalMusicFile;
		playerState: PLAYER_STATE | undefined;
	}) => {
		const plugin = usePlugin();

		return (
			<tr onDoubleClick={() => plugin.player.playTrack(song.fullPath)}>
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
	const plugin = usePlugin();
	const tracks = useStore(plugin.library.tracks);
	const { currentTrack, playerState } = useStore(plugin.player.status);
	const settings = useStore(plugin.settingsStore);
	const playlist = findPlaylist(settings, getMusicPlaylistId(settings));
	const songsLabel = tracks.length === 1 ? "song" : "songs";

	return (
		<>
			<Header />
			<div className="minstrel-songlist-playlist">
				{playlist
					? `${playlist.name} (${tracks.length} ${songsLabel})`
					: "No playlist selected. Add one in the Minstrel settings."}
			</div>
			<div className="minstrel-songlist-musiclist">
				<table className="minstrel-songlist-musiclist-table">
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
						{tracks.map((song) => (
							<SongRow
								key={song.fullPath}
								song={song}
								playerState={
									currentTrack?.fullPath === song.fullPath
										? playerState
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

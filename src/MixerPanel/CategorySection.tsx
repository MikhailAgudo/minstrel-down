import React, { useId } from "react";
import { isMusicCategory } from "src/Categories";
import { getPlayablePlaylistsIn } from "src/Playlists";
import usePlugin from "src/React/usePlugin";
import useStore from "src/React/useStore";
import { PLAYER_STATE } from "src/Types/Enums";
import { Category } from "src/Types/Interfaces";
import { sortByName } from "src/Utils/names";

/**
 * One category: its name, volume, and playlists as buttons.
 */
const CategorySection = ({
	category,
	onOpenSettings,
}: {
	category: Category;
	onOpenSettings: () => void;
}) => {
	const plugin = usePlugin();
	const settings = useStore(plugin.settingsStore);
	const isPlaying = useStore(plugin.mixer.playing).includes(category.id);
	const playlists = sortByName(
		getPlayablePlaylistsIn(settings, category.id)
	);
	const isPaused = Boolean(category.playlist) && !isPlaying;
	const nameId = useId();

	return (
		// Not aria-label: Obsidian would show that as a tooltip over the whole section
		<section className="minstrel-mixer-section" aria-labelledby={nameId}>
			<div className="minstrel-mixer-section-header">
				<h3 id={nameId} className="minstrel-mixer-section-name">
					{category.name}
				</h3>
				<span className="minstrel-mixer-section-status">
					{isPaused && "Paused"}
					{isPlaying && isMusicCategory(category) && <SongTitle />}
				</span>
				<input
					type="range"
					min="0"
					max="100"
					className="slider"
					aria-label={`${category.name} volume`}
					value={category.volume}
					onChange={(event) =>
						plugin.setCategoryVolume(category.id, Number(event.target.value))
					}
				/>
			</div>
			{playlists.length > 0 ? (
				<div className="minstrel-mixer-playlists">
					<button
						className="minstrel-mixer-playlist minstrel-mixer-playlist--off"
						aria-pressed={!isPlaying}
						onClick={() => plugin.selectPlaylist(category.id, "")}
					>
						Off
					</button>
					{playlists.map(({ id, name }) => {
						const isSelected = id === category.playlist;
						const isOn = isSelected && isPlaying;
						return (
							<button
								key={id}
								className={`minstrel-mixer-playlist ${
									isSelected && isPaused
										? "minstrel-mixer-playlist--paused"
										: ""
								}`}
								aria-pressed={isOn}
								// Clicking what's playing turns it off
								onClick={() =>
									plugin.selectPlaylist(category.id, isOn ? "" : id)
								}
							>
								{name}
							</button>
						);
					})}
				</div>
			) : (
				<div className="minstrel-mixer-hint">
					No playlists yet.{" "}
					<button className="minstrel-mixer-link" onClick={onOpenSettings}>
						Add some in the settings
					</button>
				</div>
			)}
		</section>
	);
};

/** The playing song's title. Its own component, so only it updates with the song. */
const SongTitle = () => {
	const { currentTrack, playerState } = useStore(usePlugin().player.status);
	return <>{playerState === PLAYER_STATE.PLAYING && currentTrack?.title}</>;
};

export default CategorySection;

import React, { useId } from "react";
import { PLAYER_STATE } from "src/Types/Enums";
import { Category } from "src/Types/Interfaces";
import { isMusicCategory } from "src/Categories";
import { getPlayablePlaylistsIn, sortPlaylistsByName } from "src/Playlists";
import Icon from "src/React/Icon";
import usePlugin from "src/React/usePlugin";
import useStore from "src/React/useStore";

interface MixerPanelProps {
	/** Whether it's in the sidebar, rather than in a popover */
	isPinned: boolean;
	/** Moves it to the sidebar or back. Leave out when there's nowhere to move it. */
	onTogglePin?: () => void;
	/** Called before the settings open */
	onOpenSettings?: () => void;
}

/**
 * The volume of everything, and every category with its playlists as buttons and its own volume.
 */
const MixerPanel = ({
	isPinned,
	onTogglePin,
	onOpenSettings,
}: MixerPanelProps) => {
	const plugin = usePlugin();
	const { categories } = useStore(plugin.settingsStore);
	const openSettings = () => {
		onOpenSettings?.();
		plugin.openSettings();
	};

	return (
		<div className="minstrel-mixer">
			<div className="minstrel-mixer-header">
				<MasterVolume />
				<button
					className="clickable-icon"
					aria-label="Edit categories and playlists"
					onClick={openSettings}
				>
					<Icon name="settings" />
				</button>
				{onTogglePin && (
					<button
						className="clickable-icon"
						aria-label={
							isPinned ? "Unpin from the sidebar" : "Pin to the sidebar"
						}
						onClick={onTogglePin}
					>
						<Icon name={isPinned ? "pin-off" : "pin"} />
					</button>
				)}
			</div>
			{categories.map((category) => (
				<CategorySection
					key={category.id}
					category={category}
					onOpenSettings={openSettings}
				/>
			))}
		</div>
	);
};

const MasterVolume = () => {
	const plugin = usePlugin();
	const { volume } = useStore(plugin.settingsStore);
	const isMuted = useStore(plugin.muted);

	return (
		<>
			<button
				className="clickable-icon"
				aria-label={isMuted ? "Unmute everything" : "Mute everything"}
				aria-pressed={isMuted}
				onClick={() => plugin.setMuted(!isMuted)}
			>
				<Icon name={isMuted || volume === 0 ? "volume-x" : "volume-2"} />
			</button>
			<input
				type="range"
				min="0"
				max="100"
				className="slider minstrel-mixer-master"
				aria-label="Volume of everything"
				value={volume}
				onChange={(event) => plugin.setVolume(Number(event.target.value))}
			/>
		</>
	);
};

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
	const playlists = sortPlaylistsByName(
		getPlayablePlaylistsIn(settings, category.id)
	);
	const isPaused = Boolean(category.playlist) && !isPlaying;
	const nameId = useId();

	return (
		// Not aria-label: Obsidian would show that as a tooltip over the whole section
		<section className="minstrel-mixer-category" aria-labelledby={nameId}>
			<div className="minstrel-mixer-category-header">
				<h3 id={nameId} className="minstrel-mixer-category-name">
					{category.name}
				</h3>
				<span className="minstrel-mixer-category-status">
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
				<div className="minstrel-mixer-empty">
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

export default MixerPanel;

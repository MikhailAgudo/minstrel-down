import React from "react";
import CategorySection from "src/MixerPanel/CategorySection";
import ScenesSection from "src/MixerPanel/ScenesSection";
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
 * The volume of everything, the scenes, and every category with its playlists as buttons and its own volume.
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
					aria-label="Edit scenes, categories and playlists"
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
			<ScenesSection />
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

export default MixerPanel;

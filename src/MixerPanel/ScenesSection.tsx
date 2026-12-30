import React, { useId, useState } from "react";
import { Menu } from "obsidian";
import { v4 as uuidv4 } from "uuid";
import ConfirmModal from "src/ConfirmModal/ConfirmModal";
import EditSceneModal from "src/EditSceneModal/EditSceneModal";
import usePlugin from "src/React/usePlugin";
import useStore from "src/React/useStore";
import {
	captureCategories,
	findScene,
	getSceneNameProblem,
	getSceneStatus,
} from "src/Scenes/scenes";
import { removeScene, saveScene } from "src/Settings/edits";
import { Scene } from "src/Types/Interfaces";
import { sortByName } from "src/Utils/names";

/**
 * The scenes as buttons, and ways to keep what's playing: as a new scene, or in the scene that was played.
 */
const ScenesSection = () => {
	const plugin = usePlugin();
	const settings = useStore(plugin.settingsStore);
	const playing = useStore(plugin.mixer.playing);
	const [isNaming, setIsNaming] = useState(false);
	const titleId = useId();

	const scenes = sortByName(settings.scenes);
	const activeScene = findScene(settings, settings.activeScene);
	const changes = activeScene
		? getSceneStatus(settings, playing, activeScene).changes
		: [];

	const updateScene = () => {
		if (activeScene) {
			saveScene(plugin, {
				...activeScene,
				categories: captureCategories(settings, playing, activeScene),
			});
		}
	};

	return (
		<section className="minstrel-mixer-section" aria-labelledby={titleId}>
			<div className="minstrel-mixer-section-header">
				<h3 id={titleId} className="minstrel-mixer-section-name">
					Scenes
				</h3>
				{!isNaming && (
					<button
						className="minstrel-mixer-link"
						onClick={() => setIsNaming(true)}
					>
						Save as scene
					</button>
				)}
			</div>
			{isNaming && <NewSceneForm onDone={() => setIsNaming(false)} />}
			{scenes.length > 0 ? (
				<div className="minstrel-mixer-scenes">
					{scenes.map((scene) => (
						<SceneTile key={scene.id} scene={scene} />
					))}
				</div>
			) : (
				!isNaming && (
					<div className="minstrel-mixer-hint">
						Play what you want to hear, then save it as a scene.
					</div>
				)
			)}
			{changes.length > 0 && (
				<div className="minstrel-mixer-changes">
					<span>Changed: {changes.map(({ name }) => name).join(", ")}</span>
					<button onClick={updateScene}>Update scene</button>
				</div>
			)}
		</section>
	);
};

/**
 * Plays a scene. While it's the one that was played, it shows whether anything was changed since.
 */
const SceneTile = ({ scene }: { scene: Scene }) => {
	const plugin = usePlugin();
	const settings = useStore(plugin.settingsStore);
	const playing = useStore(plugin.mixer.playing);
	const isActive = scene.id === settings.activeScene;

	let hint = "";
	if (isActive) {
		const { changes, isPaused } = getSceneStatus(settings, playing, scene);
		if (changes.length > 0) {
			hint = "Adjusted. Click to reset";
		} else if (isPaused) {
			hint = "Paused. Click to play";
		}
	}

	const showMenu = (event: React.MouseEvent) => {
		event.preventDefault();
		new Menu()
			.addItem((item) =>
				item
					.setTitle("Edit scene...")
					.setIcon("pencil")
					.onClick(() =>
						new EditSceneModal(plugin, { scene, isNew: false }).open()
					)
			)
			.addItem((item) =>
				item
					.setTitle("Remove scene...")
					.setIcon("trash-2")
					.onClick(() =>
						new ConfirmModal(
							plugin.app,
							() => removeScene(plugin, scene.id),
							"Remove scene",
							`This will remove the scene "${scene.name}". Its playlists stay. Are you sure?`,
							"Remove"
						).open()
					)
			)
			.showAtMouseEvent(event.nativeEvent);
	};

	return (
		<button
			className={`minstrel-mixer-scene ${
				hint ? "minstrel-mixer-scene--adjusted" : ""
			}`}
			aria-pressed={isActive}
			onClick={() => plugin.playScene(scene.id)}
			onContextMenu={showMenu}
		>
			<span className="minstrel-mixer-scene-name">{scene.name}</span>
			{hint && <span className="minstrel-mixer-scene-hint">{hint}</span>}
		</button>
	);
};

/**
 * Asks for a name and saves what's playing under it.
 */
const NewSceneForm = ({ onDone }: { onDone: () => void }) => {
	const plugin = usePlugin();
	const settings = useStore(plugin.settingsStore);
	const playing = useStore(plugin.mixer.playing);
	const [name, setName] = useState("");
	const problem = getSceneNameProblem(settings, name);
	const isValid = name.trim() !== "" && !problem;

	const save = async (event: React.FormEvent) => {
		event.preventDefault();
		if (!isValid) {
			return;
		}
		const scene: Scene = {
			id: uuidv4(),
			name: name.trim(),
			categories: captureCategories(settings, playing),
		};
		plugin.settings.activeScene = scene.id;
		onDone();
		await saveScene(plugin, scene);
	};

	return (
		<form className="minstrel-mixer-new-scene" onSubmit={save}>
			<input
				type="text"
				aria-label="Scene name"
				placeholder="Name this scene"
				value={name}
				autoFocus
				onChange={(event) => setName(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === "Escape") {
						// Only close the form, not the whole panel
						event.stopPropagation();
						onDone();
					}
				}}
			/>
			<button type="submit" className="mod-cta" disabled={!isValid}>
				Save
			</button>
			<button type="button" onClick={onDone}>
				Cancel
			</button>
			{(problem || playing.length === 0) && (
				<div className="minstrel-mixer-hint">
					{problem || "Nothing is playing, so this saves a silent scene."}
				</div>
			)}
		</form>
	);
};

export default ScenesSection;

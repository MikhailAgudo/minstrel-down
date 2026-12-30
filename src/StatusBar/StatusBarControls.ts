import { Component, setIcon } from "obsidian";
import type MinstrelPlugin from "main";
import { isMusicCategory } from "src/Categories";
import MixerPopover from "src/MixerPanel/MixerPopover";
import { MIXER_ICON } from "src/MixerPanel/MixerView";
import { findPlaylist } from "src/Playlists";
import { findScene, getSceneStatus } from "src/Scenes/scenes";
import { PLAYER_STATE } from "src/Types/Enums";
import { PlayerStatus } from "src/Types/Interfaces";

/**
 * The mini player in the status bar: playback buttons for the music, a button that opens the mixer panel, now
 * playing text and volume.
 */
export default class StatusBarControls extends Component {
	private plugin: MinstrelPlugin;
	private containerEl: HTMLElement;
	private playButton: HTMLButtonElement;
	private pauseButton: HTMLButtonElement;
	private mixerButton: HTMLButtonElement;
	/** The scene's name, on the mixer button */
	private sceneLabel: HTMLSpanElement;
	/** The mixer panel, while it's open above the status bar */
	private mixerPopover?: MixerPopover;
	private nowPlayingRoot: HTMLDivElement;
	private nowPlaying: HTMLDivElement;
	private volumeIcons: HTMLDivElement;
	private volumeMutedIcon: HTMLDivElement;
	private volumeLowIcon: HTMLDivElement;
	private volumeHighIcon: HTMLDivElement;
	private volumeSlider: HTMLInputElement;
	/** "Title - Artist" of the current song, or "" */
	private songTitle = "";

	constructor(plugin: MinstrelPlugin, containerEl: HTMLElement) {
		super();
		this.plugin = plugin;
		this.containerEl = containerEl;
		containerEl.addClass("minstrel-statusbar");

		const previousButton = this.createButton(
			"skip-back",
			"Previous track",
			"minstrel-statusbar-previousbutton"
		);
		previousButton.onclick = () => this.plugin.player.previous();

		this.playButton = this.createButton("play", "Play");
		this.playButton.onclick = () => this.plugin.player.play();

		this.pauseButton = this.createButton("pause", "Pause");
		this.pauseButton.onclick = () => this.plugin.player.pause();

		const nextButton = this.createButton(
			"skip-forward",
			"Next track",
			"minstrel-statusbar-nextbutton"
		);
		nextButton.onclick = () => this.plugin.player.next();

		this.mixerButton = this.createButton(
			MIXER_ICON,
			"Mixer",
			"minstrel-statusbar-mixerbutton"
		);
		this.sceneLabel = this.mixerButton.createSpan({
			cls: "minstrel-statusbar-scene",
		});
		this.mixerButton.setAttr("aria-expanded", "false");
		this.mixerButton.onclick = () => this.toggleMixer();

		this.nowPlayingRoot = containerEl.createDiv({
			cls: "minstrel-statusbar-nowplaying",
		});
		this.nowPlaying = this.nowPlayingRoot.createDiv({
			cls: "minstrel-statusbar-nowplaying-text",
		});

		this.volumeIcons = containerEl.createDiv({
			cls: "minstrel-statusbar-volumeIcons",
			attr: { "aria-label": "Mute", role: "button" },
		});
		this.volumeMutedIcon = this.volumeIcons.createDiv();
		setIcon(this.volumeMutedIcon, "volume-x");
		this.volumeLowIcon = this.volumeIcons.createDiv();
		setIcon(this.volumeLowIcon, "volume-1");
		this.volumeHighIcon = this.volumeIcons.createDiv();
		setIcon(this.volumeHighIcon, "volume-2");

		this.volumeSlider = containerEl.createEl("input", {
			attr: { type: "range", min: 0, max: 100, "aria-label": "Volume" },
		});
	}

	onload() {
		this.registerDomEvent(this.volumeSlider, "input", () =>
			this.plugin.setVolume(parseInt(this.volumeSlider.value))
		);
		this.registerDomEvent(this.volumeIcons, "click", () =>
			this.plugin.setMuted(!this.plugin.muted.get())
		);

		this.register(
			this.plugin.player.status.subscribe((status) =>
				this.showStatus(status)
			)
		);
		this.register(
			this.plugin.mixer.playing.subscribe(() => this.showSelection())
		);
		this.register(this.plugin.muted.subscribe(() => this.showVolume()));
		this.register(
			this.plugin.settingsStore.subscribe(() => {
				// Categories and playlists may have been switched or renamed, or the volume changed
				this.showSelection();
				this.showVolume();
			})
		);

		this.showStatus(this.plugin.player.status.get());
		this.updateLayout();
		this.showVolume();
	}

	/**
	 * Apply the status bar settings: compact mode and title scrolling.
	 */
	updateLayout() {
		const { compactStatusBar, scrollSongTitle } = this.plugin.settings;
		this.sceneLabel.toggle(!compactStatusBar);
		this.nowPlayingRoot.toggle(!compactStatusBar);
		this.volumeIcons.toggle(!compactStatusBar);
		this.volumeSlider.toggle(!compactStatusBar);
		this.nowPlayingRoot.toggleClass(
			"minstrel-statusbar-nowplaying--noscroll",
			!scrollSongTitle
		);
	}

	/**
	 * Show the master volume, and whether it's muted.
	 */
	private showVolume() {
		const { volume } = this.plugin.settings;
		const isMuted = this.plugin.muted.get();
		const isSilent = isMuted || volume === 0;
		this.volumeSlider.value = String(volume);
		this.volumeMutedIcon.toggle(isSilent);
		this.volumeLowIcon.toggle(!isSilent && volume <= 50);
		this.volumeHighIcon.toggle(!isSilent && volume > 50);
		this.volumeIcons.setAttr("aria-label", isMuted ? "Unmute" : "Mute");
	}

	/**
	 * Show or hide the mixer panel: in the sidebar when it's pinned there, or else above the status bar.
	 */
	private toggleMixer() {
		if (this.mixerPopover) {
			this.closeMixer();
		} else if (!this.plugin.toggleMixerView()) {
			this.openMixer();
		}
	}

	/**
	 * Show the mixer panel above the status bar.
	 */
	openMixer() {
		if (!this.mixerPopover) {
			this.mixerPopover = this.addChild(
				new MixerPopover(this.plugin, this.mixerButton, () =>
					this.closeMixer()
				)
			);
			this.mixerButton.setAttr("aria-expanded", "true");
		}
	}

	private closeMixer() {
		if (this.mixerPopover) {
			this.removeChild(this.mixerPopover);
			this.mixerPopover = undefined;
			this.mixerButton.setAttr("aria-expanded", "false");
		}
	}

	private showStatus({ currentTrack, playerState }: PlayerStatus) {
		const isPlaying = playerState === PLAYER_STATE.PLAYING;
		this.playButton.toggle(!isPlaying);
		this.pauseButton.toggle(isPlaying);

		const artist = currentTrack?.artist ? ` - ${currentTrack.artist}` : "";
		this.songTitle = currentTrack ? `${currentTrack.title}${artist}` : "";
		this.nowPlaying.setText(this.songTitle);
		this.nowPlayingRoot.setAttr("aria-label", this.songTitle);
		this.showSelection();
	}

	/**
	 * The mixer button shows the scene. Its tooltip also lists every category that's on, and the song, which
	 * matters most in compact mode. It's highlighted while anything plays under the music.
	 */
	private showSelection() {
		const { settings, mixer } = this.plugin;
		const playing = mixer.playing.get();
		const lines = settings.categories
			.filter((category) => category.playlist)
			.map(({ id, name, playlist }) => {
				const playlistName = findPlaylist(settings, playlist)?.name;
				return `${name}: ${playlistName}${
					playing.includes(id) ? "" : " (paused)"
				}`;
			});
		if (this.songTitle) {
			lines.push(`Song: ${this.songTitle}`);
		}

		const scene = findScene(settings, settings.activeScene);
		const isAdjusted =
			scene && getSceneStatus(settings, playing, scene).changes.length > 0;
		const sceneText = scene
			? `${scene.name}${isAdjusted ? " (adjusted)" : ""}`
			: "";
		this.sceneLabel.setText(sceneText);
		lines.unshift(scene ? `Scene: ${sceneText}` : "Mixer");
		this.mixerButton.setAttr("aria-label", lines.join("\n"));
		this.mixerButton.toggleClass(
			"is-active",
			settings.categories.some(
				(category) =>
					!isMusicCategory(category) && playing.includes(category.id)
			)
		);
	}

	private createButton(icon: string, label: string, cls?: string) {
		const button = this.containerEl.createEl("button", {
			cls,
			attr: { "aria-label": label },
		});
		setIcon(button, icon);
		return button;
	}
}

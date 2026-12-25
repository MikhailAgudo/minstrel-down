import { Component, Menu, setIcon } from "obsidian";
import type MinstrelPlugin from "main";
import {
	findPlaylist,
	getPlayablePlaylists,
	sortPlaylistsByName,
} from "src/Playlists";
import { PLAYER_STATE } from "src/Types/Enums";
import { PlayerStatus } from "src/Types/Interfaces";

/**
 * The mini player in the status bar: playback buttons, playlist and ambience pickers, now playing text and
 * volume.
 */
export default class StatusBarControls extends Component {
	private plugin: MinstrelPlugin;
	private containerEl: HTMLElement;
	private playButton: HTMLButtonElement;
	private pauseButton: HTMLButtonElement;
	private playlistButton: HTMLButtonElement;
	private ambienceButton: HTMLButtonElement;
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

		this.playlistButton = this.createButton(
			"list-music",
			"Change playlist",
			"minstrel-statusbar-playlistbutton"
		);
		this.playlistButton.onclick = (event) => this.showPlaylistMenu(event);

		this.ambienceButton = this.createButton(
			"wind",
			"Ambience",
			"minstrel-statusbar-ambiencebutton"
		);
		this.ambienceButton.onclick = (event) => this.showAmbienceMenu(event);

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
			attr: { type: "range", min: 0, max: 100, "aria-label": "Music volume" },
		});
	}

	onload() {
		this.registerDomEvent(this.volumeSlider, "input", () =>
			this.plugin.setVolume(parseInt(this.volumeSlider.value))
		);
		this.registerDomEvent(this.volumeIcons, "click", () =>
			this.plugin.setMuted(!this.plugin.muted)
		);

		this.register(
			this.plugin.player.status.subscribe((status) =>
				this.showStatus(status)
			)
		);
		this.register(
			this.plugin.ambiencePlayer.status.subscribe(() =>
				this.showAmbience()
			)
		);
		this.register(
			this.plugin.settingsStore.subscribe(() => {
				// Playlists may have been renamed
				this.showPlaylist();
				this.showAmbience();
			})
		);

		this.showStatus(this.plugin.player.status.get());
		this.showAmbience();
		this.updateLayout();
		this.showVolume();
	}

	/**
	 * Apply the status bar settings: compact mode and title scrolling.
	 */
	updateLayout() {
		const { compactStatusBar, scrollSongTitle } = this.plugin.settings;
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
	showVolume() {
		const { volume } = this.plugin.settings;
		const muted = this.plugin.muted || volume === 0;
		this.volumeSlider.value = String(volume);
		this.volumeMutedIcon.toggle(muted);
		this.volumeLowIcon.toggle(!muted && volume <= 50);
		this.volumeHighIcon.toggle(!muted && volume > 50);
		this.volumeIcons.setAttr("aria-label", this.plugin.muted ? "Unmute" : "Mute");
	}

	/**
	 * Show the playlists in a menu at the button, with the playing one checked.
	 */
	private showPlaylistMenu(event: MouseEvent) {
		const { settings } = this.plugin;
		const menu = new Menu();

		const hasPlaylists = this.addPlaylistItems(
			menu,
			settings.playlist,
			(playlistId) => this.plugin.selectPlaylist(playlistId)
		);
		this.addSettingsItem(
			menu,
			hasPlaylists ? "Edit playlists..." : "Add a playlist..."
		);

		menu.showAtMouseEvent(event);
	}

	/**
	 * Show the playlists that can play as ambience, with the current one checked, and a way to turn it off.
	 */
	private showAmbienceMenu(event: MouseEvent) {
		const { settings, ambiencePlayer } = this.plugin;
		const menu = new Menu();

		if (settings.ambiencePlaylist) {
			const isPlaying = ambiencePlayer.isPlaying;
			menu.addItem((item) =>
				item
					.setTitle(isPlaying ? "Pause ambience" : "Play ambience")
					.setIcon(isPlaying ? "pause" : "play")
					.onClick(() =>
						isPlaying ? ambiencePlayer.pause() : ambiencePlayer.play()
					)
			);
			menu.addItem((item) =>
				item
					.setTitle("Turn off ambience")
					.setIcon("square")
					.onClick(() => this.plugin.changeAmbience(""))
			);
			menu.addSeparator();
		}

		const hasPlaylists = this.addPlaylistItems(
			menu,
			settings.ambiencePlaylist,
			(playlistId) => this.plugin.selectAmbience(playlistId)
		);
		this.addSettingsItem(
			menu,
			hasPlaylists ? "Ambience settings..." : "Add a playlist..."
		);

		menu.showAtMouseEvent(event);
	}

	/**
	 * Adds one item per playable playlist, in alphabetical order with the selected one checked, then a separator.
	 * @returns whether there was any playlist to add
	 */
	private addPlaylistItems(
		menu: Menu,
		selectedId: string,
		onPick: (playlistId: string) => void
	): boolean {
		const playlists = sortPlaylistsByName(
			getPlayablePlaylists(this.plugin.settings)
		);
		playlists.forEach((playlist) => {
			menu.addItem((item) =>
				item
					.setTitle(playlist.name)
					.setChecked(playlist.id === selectedId)
					.onClick(() => onPick(playlist.id))
			);
		});
		if (playlists.length > 0) {
			menu.addSeparator();
		}
		return playlists.length > 0;
	}

	/** The last menu item, which opens the Minstrel settings */
	private addSettingsItem(menu: Menu, title: string) {
		menu.addItem((item) =>
			item
				.setTitle(title)
				.setIcon("settings")
				.onClick(() => this.plugin.openSettings())
		);
	}

	private showAmbience() {
		const { settings, ambiencePlayer } = this.plugin;
		const ambience = settings.ambiencePlaylist
			? findPlaylist(settings, settings.ambiencePlaylist)
			: undefined;
		const isPlaying = Boolean(ambience) && ambiencePlayer.isPlaying;
		this.ambienceButton.toggleClass("is-active", isPlaying);
		this.ambienceButton.setAttr(
			"aria-label",
			ambience
				? `Ambience: ${ambience.name}${isPlaying ? "" : " (paused)"}`
				: "Ambience: off"
		);
	}

	private showStatus({ currentTrack, playerState }: PlayerStatus) {
		const isPlaying = playerState === PLAYER_STATE.PLAYING;
		this.playButton.toggle(!isPlaying);
		this.pauseButton.toggle(isPlaying);

		const artist = currentTrack?.artist ? ` - ${currentTrack.artist}` : "";
		this.songTitle = currentTrack ? `${currentTrack.title}${artist}` : "";
		this.nowPlaying.setText(this.songTitle);
		this.nowPlayingRoot.setAttr("aria-label", this.songTitle);
		this.showPlaylist();
	}

	/**
	 * The playlist button's tooltip shows the playlist and song, which matters most in compact mode.
	 */
	private showPlaylist() {
		const playlistName = findPlaylist(this.plugin.settings)?.name;
		this.playlistButton.setAttr(
			"aria-label",
			[
				playlistName ? `Playlist: ${playlistName}` : "Change playlist",
				this.songTitle ? `Now playing: ${this.songTitle}` : "",
			]
				.filter(Boolean)
				.join("\n")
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

import { Component, Menu, setIcon } from "obsidian";
import type MinstrelPlugin from "main";
import { getBackgroundCategories } from "src/Categories";
import {
	findPlaylist,
	getPlayablePlaylistsIn,
	sortPlaylistsByName,
} from "src/Playlists";
import { PLAYER_STATE } from "src/Types/Enums";
import { Category, PlayerStatus } from "src/Types/Interfaces";

/**
 * The mini player in the status bar: playback buttons, a menu for the music and one for the other categories,
 * now playing text and volume.
 */
export default class StatusBarControls extends Component {
	private plugin: MinstrelPlugin;
	private containerEl: HTMLElement;
	private playButton: HTMLButtonElement;
	private pauseButton: HTMLButtonElement;
	private playlistButton: HTMLButtonElement;
	private backgroundButton: HTMLButtonElement;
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

		this.backgroundButton = this.createButton(
			"wind",
			"Background",
			"minstrel-statusbar-backgroundbutton"
		);
		this.backgroundButton.onclick = (event) => this.showBackgroundMenu(event);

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
			this.plugin.setMuted(!this.plugin.muted)
		);

		this.register(
			this.plugin.player.status.subscribe((status) =>
				this.showStatus(status)
			)
		);
		this.register(
			this.plugin.mixer.playing.subscribe(() => this.showBackground())
		);
		this.register(
			this.plugin.settingsStore.subscribe(() => {
				// Categories and playlists may have been switched or renamed
				this.showPlaylist();
				this.showBackground();
			})
		);

		this.showStatus(this.plugin.player.status.get());
		this.showBackground();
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
	 * Show the music playlists in a menu at the button, with the playing one checked.
	 */
	private showPlaylistMenu(event: MouseEvent) {
		const { music } = this.plugin;
		const menu = new Menu();
		const hasPlaylists = this.addPlaylistItems(menu, music);
		if (hasPlaylists) {
			menu.addSeparator();
		}
		this.addSettingsItem(
			menu,
			hasPlaylists ? "Edit playlists..." : "Add a playlist..."
		);
		menu.showAtMouseEvent(event);
	}

	/**
	 * Show every other category with its playlists, the playing ones checked, and a way to turn each off.
	 */
	private showBackgroundMenu(event: MouseEvent) {
		const menu = new Menu();
		getBackgroundCategories(this.plugin.settings).forEach((category) => {
			menu.addItem((item) => item.setTitle(category.name).setIsLabel(true));
			const hasPlaylists = this.addPlaylistItems(menu, category);
			menu.addItem((item) =>
				hasPlaylists
					? item
							.setTitle("Off")
							.setChecked(!category.playlist)
							.onClick(() => this.plugin.selectPlaylist(category.id, ""))
					: item.setTitle("No playlists yet").setDisabled(true)
			);
			menu.addSeparator();
		});
		this.addSettingsItem(menu, "Edit categories...");
		menu.showAtMouseEvent(event);
	}

	/**
	 * Adds one item per playable playlist of a category, in alphabetical order with the selected one checked.
	 * @returns whether there was any playlist to add
	 */
	private addPlaylistItems(menu: Menu, category: Category): boolean {
		const playlists = sortPlaylistsByName(
			getPlayablePlaylistsIn(this.plugin.settings, category.id)
		);
		playlists.forEach((playlist) => {
			menu.addItem((item) =>
				item
					.setTitle(playlist.name)
					.setChecked(playlist.id === category.playlist)
					.onClick(() =>
						this.plugin.selectPlaylist(category.id, playlist.id)
					)
			);
		});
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

	/**
	 * Highlight the button while anything plays under the music. Its tooltip lists what's selected.
	 */
	private showBackground() {
		const { settings, mixer } = this.plugin;
		const playing = mixer.playing.get();
		const categories = getBackgroundCategories(settings);
		this.backgroundButton.toggleClass(
			"is-active",
			categories.some(({ id }) => playing.includes(id))
		);

		const lines = categories
			.filter((category) => category.playlist)
			.map(({ id, name, playlist }) => {
				const playlistName = findPlaylist(settings, playlist)?.name;
				return `${name}: ${playlistName}${
					playing.includes(id) ? "" : " (paused)"
				}`;
			});
		this.backgroundButton.setAttr(
			"aria-label",
			lines.length > 0 ? lines.join("\n") : "Background: off"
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
		const playlistName = findPlaylist(
			this.plugin.settings,
			this.plugin.music.playlist
		)?.name;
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

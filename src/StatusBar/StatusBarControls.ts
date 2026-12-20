import { Component, setIcon } from "obsidian";
import type MinstrelPlugin from "main";
import { MY_MUSIC_PLAYLIST_ID, customPlaylistId } from "src/Playlists";
import { PLAYER_STATE } from "src/Types/Enums";
import { PlayerStatus } from "src/Types/Interfaces";

/**
 * The mini player in the status bar: playback buttons, playlist picker, now playing text and volume.
 */
export default class StatusBarControls extends Component {
	private plugin: MinstrelPlugin;
	private containerEl: HTMLElement;
	private playButton: HTMLButtonElement;
	private pauseButton: HTMLButtonElement;
	private playlistSelect: HTMLSelectElement;
	private nowPlayingRoot: HTMLDivElement;
	private nowPlaying: HTMLDivElement;
	private volumeMutedIcon: HTMLDivElement;
	private volumeLowIcon: HTMLDivElement;
	private volumeHighIcon: HTMLDivElement;
	private volumeSlider: HTMLInputElement;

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

		// The select is invisible and stretched over the button, so clicking the icon opens the native list
		const playlistButton = this.createButton(
			"list-music",
			"Change playlist",
			"minstrel-statusbar-playlistbutton"
		);
		this.playlistSelect = playlistButton.createEl("select", {
			cls: "minstrel-statusbar-playlistselect",
		});
		this.playlistSelect.onchange = () =>
			this.plugin.changePlaylist(this.playlistSelect.value);

		this.nowPlayingRoot = containerEl.createDiv({
			cls: "minstrel-statusbar-nowplaying",
		});
		this.nowPlaying = this.nowPlayingRoot.createDiv({
			cls: "minstrel-statusbar-nowplaying-text",
		});

		const volumeIcons = containerEl.createDiv({
			cls: "minstrel-statusbar-volumeIcons",
		});
		this.volumeMutedIcon = volumeIcons.createDiv();
		setIcon(this.volumeMutedIcon, "volume-x");
		this.volumeLowIcon = volumeIcons.createDiv();
		setIcon(this.volumeLowIcon, "volume-1");
		this.volumeHighIcon = volumeIcons.createDiv();
		setIcon(this.volumeHighIcon, "volume-2");

		this.volumeSlider = containerEl.createEl("input", {
			attr: { type: "range", min: 0, max: 100 },
		});
	}

	onload() {
		this.registerDomEvent(this.volumeSlider, "input", () =>
			this.plugin.setVolume(parseInt(this.volumeSlider.value))
		);

		this.register(
			this.plugin.player.status.subscribe((status) =>
				this.showStatus(status)
			)
		);

		this.showStatus(this.plugin.player.status.get());
		this.refreshPlaylistOptions();
		this.updateScroll();
		this.showVolume(this.plugin.settings.volume);
	}

	/**
	 * Fill the playlist picker with every playlist, and select the current one.
	 */
	refreshPlaylistOptions() {
		this.playlistSelect.replaceChildren();

		this.plugin.settings.playlists.forEach((playlist) => {
			if (playlist.folder) {
				this.playlistSelect.createEl("option", {
					text: playlist.name,
					value: customPlaylistId(playlist),
				});
			}
		});

		this.playlistSelect.createEl("option", {
			text: "My Music",
			value: MY_MUSIC_PLAYLIST_ID,
		});

		this.playlistSelect.value = this.plugin.settings.playlist;
	}

	/**
	 * Scroll the song title or not, depending on the user's settings.
	 */
	updateScroll() {
		this.nowPlayingRoot.toggleClass(
			"minstrel-statusbar-nowplaying--noscroll",
			!this.plugin.settings.scrollSongTitle
		);
	}

	/**
	 * @param volume 0 to 100
	 */
	showVolume(volume: number) {
		this.volumeSlider.value = String(volume);
		this.volumeMutedIcon.toggle(volume === 0);
		this.volumeLowIcon.toggle(volume > 0 && volume <= 50);
		this.volumeHighIcon.toggle(volume > 50);
	}

	private showStatus({ currentTrack, playerState }: PlayerStatus) {
		const isPlaying = playerState === PLAYER_STATE.PLAYING;
		this.playButton.toggle(!isPlaying);
		this.pauseButton.toggle(isPlaying);

		const artist = currentTrack?.artist ? ` - ${currentTrack.artist}` : "";
		const text = currentTrack ? `${currentTrack.title}${artist}` : "";
		this.nowPlaying.setText(text);
		this.nowPlayingRoot.setAttr("aria-label", text);

		this.playlistSelect.value = this.plugin.settings.playlist;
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

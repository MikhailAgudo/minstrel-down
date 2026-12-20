import { Component } from "obsidian";
import type Player from "src/Player/Player";
import { PLAYER_STATE } from "src/Types/Enums";
import { PlayerStatus } from "src/Types/Interfaces";

const ACTIONS: MediaSessionAction[] = [
	"play",
	"pause",
	"stop",
	"previoustrack",
	"nexttrack",
	"seekto",
];

/**
 * Connects the music player to the operating system's media controls: keyboard media keys, headset buttons,
 * and the media overlay or lock screen that shows the song and its controls.
 */
export default class MediaSessionControls extends Component {
	private player: Player;
	/** Last position given to the system, to notice seeks */
	private lastPosition = { position: 0, time: 0 };

	constructor(player: Player) {
		super();
		this.player = player;
	}

	private get session(): MediaSession | undefined {
		return typeof navigator !== "undefined" && "mediaSession" in navigator
			? navigator.mediaSession
			: undefined;
	}

	onload() {
		const session = this.session;
		if (!session) {
			return;
		}

		this.setHandler("play", () => this.player.play());
		this.setHandler("pause", () => this.player.pause());
		this.setHandler("stop", () => this.player.pause());
		this.setHandler("previoustrack", () => this.player.previous());
		this.setHandler("nexttrack", () => this.player.next());
		this.setHandler("seekto", (details) => {
			const duration = this.player.duration;
			if (details.seekTime !== undefined && duration) {
				this.player.seekToFraction(details.seekTime / duration);
				this.updatePosition();
			}
		});

		this.register(
			this.player.status.subscribe((status) => this.showStatus(status))
		);
		// The system moves its progress bar on by itself while playing, so only tell it about jumps (seeks)
		this.register(
			this.player.playbackTime.subscribe(({ currentTime }) => {
				const { position, time } = this.lastPosition;
				const expected = this.player.isPlaying
					? position + (Date.now() - time) / 1000
					: position;
				if (Math.abs(currentTime - expected) > 1.5) {
					this.updatePosition();
				}
			})
		);
		this.showStatus(this.player.status.get());
	}

	onunload() {
		const session = this.session;
		if (!session) {
			return;
		}
		ACTIONS.forEach((action) => this.setHandler(action, null));
		session.metadata = null;
		session.playbackState = "none";
	}

	private showStatus({ currentTrack, playerState, duration }: PlayerStatus) {
		const session = this.session;
		if (!session) {
			return;
		}

		if (!currentTrack) {
			session.metadata = null;
			session.playbackState = "none";
			return;
		}

		const title = currentTrack.title || currentTrack.fileName;
		const metadata = session.metadata;
		// Setting metadata again makes some systems show the overlay again, so only set it when the song changes
		if (
			!metadata ||
			metadata.title !== title ||
			metadata.artist !== (currentTrack.artist ?? "") ||
			metadata.album !== (currentTrack.album ?? "")
		) {
			session.metadata = new MediaMetadata({
				title,
				artist: currentTrack.artist ?? "",
				album: currentTrack.album ?? "",
			});
		}

		session.playbackState =
			playerState === PLAYER_STATE.PLAYING ? "playing" : "paused";

		if (duration) {
			this.updatePosition();
		}
	}

	/**
	 * Lets the system show a progress bar for the song.
	 */
	private updatePosition() {
		const duration = this.player.duration;
		if (!this.session?.setPositionState || !duration) {
			return;
		}
		const position = Math.min(this.player.currentTime, duration);
		this.lastPosition = { position, time: Date.now() };
		try {
			this.session.setPositionState({
				duration,
				position,
				playbackRate: 1,
			});
		} catch {
			// Rejected when the values are briefly inconsistent while a track loads. Not worth reporting.
		}
	}

	private setHandler(
		action: MediaSessionAction,
		handler: MediaSessionActionHandler | null
	) {
		try {
			this.session?.setActionHandler(action, handler);
		} catch {
			// Older versions don't support every action
		}
	}
}

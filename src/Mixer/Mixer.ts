import { Component, TAbstractFile } from "obsidian";
import { MUSIC_CATEGORY_ID } from "src/Categories";
import Channel, { ChannelContext } from "src/Mixer/Channel";
import Store from "src/Utils/Store";

/**
 * Plays all categories together, with one channel each.
 */
export default class Mixer extends Component {
	/** Ids of the categories that are playing */
	playing: Store<string[]> = new Store<string[]>([]);
	/** The music's channel, which always exists */
	readonly music: Channel;

	private context: ChannelContext;
	private channels = new Map<string, Channel>();

	constructor(context: ChannelContext) {
		super();
		this.context = context;
		this.music = this.addChannel(MUSIC_CATEGORY_ID);
		this.sync();
	}

	/**
	 * Adds channels for new categories, and fades out and removes those of removed ones.
	 * Call it whenever categories were added or removed.
	 */
	sync() {
		const ids = this.context.settings().categories.map(({ id }) => id);
		ids.forEach((id) => {
			if (!this.channels.has(id)) {
				this.addChannel(id);
			}
		});

		this.channels.forEach((channel, id) => {
			if (channel !== this.music && !ids.includes(id)) {
				this.channels.delete(id);
				channel.player.stop().then(() => this.removeChild(channel));
			}
		});
		this.publishPlaying();
	}

	private addChannel(categoryId: string): Channel {
		const channel = this.addChild(new Channel(categoryId, this.context));
		channel.register(
			channel.player.status.subscribe(() => this.publishPlaying())
		);
		this.channels.set(categoryId, channel);
		return channel;
	}

	private publishPlaying() {
		const playing = Array.from(this.channels.values())
			.filter((channel) => channel.player.isPlaying)
			.map((channel) => channel.categoryId);
		// The status also changes with every track, which doesn't matter here
		if (playing.join() !== this.playing.get().join()) {
			this.playing.set(playing);
		}
	}

	get(categoryId: string): Channel | undefined {
		return this.channels.get(categoryId);
	}

	forEach(callback: (channel: Channel) => void) {
		this.channels.forEach((channel) => callback(channel));
	}

	/**
	 * Index every selected playlist, then load what was playing last time, and play if autoplay is on.
	 */
	async restore() {
		const channels = Array.from(this.channels.values());
		await Promise.all(
			channels.map((channel) => channel.library.refresh("background"))
		);
		channels.forEach((channel) => channel.restore());
	}

	/**
	 * Apply a change of volume or mute to every channel.
	 */
	updateVolume() {
		this.forEach((channel) => channel.player.updateVolume());
	}

	onVaultChange(file: TAbstractFile, ...paths: string[]) {
		this.forEach((channel) => channel.library.onVaultChange(file, ...paths));
	}

	renamePath(oldPath: string, newPath: string) {
		this.forEach((channel) => channel.renamePath(oldPath, newPath));
	}
}

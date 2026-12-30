import { Component, TAbstractFile } from "obsidian";
import { MUSIC_CATEGORY_ID } from "src/Categories";
import Channel, { ChannelContext } from "src/Mixer/Channel";
import Store from "src/Utils/Store";

/**
 * Plays all categories together, with one channel each.
 */
export default class Mixer extends Component {
	/** Ids of the categories that are playing, or about to */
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
			channel.isOn.subscribe(() => this.publishPlaying())
		);
		this.channels.set(categoryId, channel);
		return channel;
	}

	private publishPlaying() {
		const playing = Array.from(this.channels.values())
			.filter((channel) => channel.isOn.get())
			.map((channel) => channel.categoryId);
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
	 * Index every selected playlist, then load what was selected last time. With autoplay, what was playing
	 * plays again, or the music when nothing was.
	 */
	async restore() {
		const { autoplay, categories } = this.context.settings();
		const wasPlaying = categories
			.filter((category) => category.playing)
			.map(({ id }) => id);
		if (wasPlaying.length === 0) {
			wasPlaying.push(MUSIC_CATEGORY_ID);
		}
		const channels = Array.from(this.channels.values());
		await Promise.all(
			channels.map((channel) => channel.library.refresh("background"))
		);
		channels.forEach((channel) =>
			channel.restore(autoplay && wasPlaying.includes(channel.categoryId))
		);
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

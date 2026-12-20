import React, { useLayoutEffect, useRef, useState } from "react";
import Icon from "../Icon/Icon";
import Search from "../Search/Search";
import {
	ElapsedTime,
	RemainingTime,
	SeekBar,
} from "../PlaybackProgress/PlaybackProgress";
import { PLAYER_STATE } from "src/Types/Enums";
import usePlugin from "../../Hooks/usePlugin";
import useStore from "../../Hooks/useStore";

const Header = () => {
	const plugin = usePlugin();
	const { currentTrack, playerState, duration: reportedDuration } = useStore(
		plugin.player.status
	);
	const { volume, shuffle } = useStore(plugin.settingsStore);
	const titleElementRef = useRef<HTMLDivElement>(null);
	const [shouldScrollTitle, setShouldScrollTitle] = useState(false);

	// Prefer the duration reported by the audio element: the one from the file's tags can be missing or wrong
	const duration = reportedDuration || currentTrack?.duration || 0;

	// Scroll the title only when it doesn't fit. Measured after render, once the new title is in the DOM.
	useLayoutEffect(() => {
		const element = titleElementRef.current;
		setShouldScrollTitle(
			element ? element.scrollWidth > element.clientWidth : false
		);
	}, [currentTrack?.title]);

	return (
		<div className="minstrel-mymusic-header">
			<div className="minstrel-mymusic-left">
				<div className="minstrel-mymusic-left-controls">
					<button
						className="minstrel-mymusic-left-controls-button"
						aria-label="Previous track"
						onClick={() => plugin.player.previous()}
					>
						<Icon name="skip-back" />
					</button>
					{playerState === PLAYER_STATE.PLAYING ? (
						<button
							className="minstrel-mymusic-left-controls-button minstrel-mymusic-left-controls-button--large"
							aria-label="Pause"
							onClick={() => plugin.player.pause()}
						>
							<Icon name="pause" />
						</button>
					) : (
						<button
							className="minstrel-mymusic-left-controls-button minstrel-mymusic-left-controls-button--large"
							aria-label="Play"
							onClick={() => plugin.player.play()}
						>
							<Icon name="play" />
						</button>
					)}
					<button
						className="minstrel-mymusic-left-controls-button"
						aria-label="Next track"
						onClick={() => plugin.player.next()}
					>
						<Icon name="skip-forward" />
					</button>
				</div>
			</div>
			<div className="minstrel-mymusic-volume">
				<input
					type="range"
					min="0"
					max="100"
					aria-label="Volume"
					value={volume}
					onChange={(e) => plugin.setVolume(parseInt(e.target.value))}
				/>
			</div>
			<div className="minstrel-mymusic-middle">
				{currentTrack && (
					<>
						<div className="minstrel-mymusic-middle-line1">
							<div className="minstrel-mymusic-middle-line1-left">
								<button
									className={`minstrel-mymusic-middle-line1-button ${
										shuffle
											? "minstrel-mymusic-middle-line1-button--active"
											: ""
									}`}
									aria-label="Shuffle"
									onClick={() => plugin.toggleShuffle()}
								>
									<Icon name="shuffle" />
								</button>
							</div>
							<div
								className={`minstrel-mymusic-middle-line1-title ${
									shouldScrollTitle
										? "minstrel-mymusic-middle-line1-title--scroll"
										: ""
								}`}
								ref={titleElementRef}
							>
								<span className="minstrel-mymusic-middle-line1-title-text">
									{currentTrack.title}
								</span>
							</div>
							<div className="minstrel-mymusic-middle-line1-right"></div>
						</div>
						<div className="minstrel-mymusic-middle-line2">
							<div className="minstrel-mymusic-middle-line2-left">
								<ElapsedTime />
							</div>
							<div className="minstrel-mymusic-middle-line2-artist">
								{currentTrack.artist}
							</div>
							<div className="minstrel-mymusic-middle-line2-right">
								<RemainingTime duration={duration} />
							</div>
						</div>
						<SeekBar duration={duration} />
					</>
				)}
			</div>
			<div className="minstrel-mymusic-right">
				<Search />
			</div>
		</div>
	);
};

export default Header;

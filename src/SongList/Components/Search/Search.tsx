import React, { useEffect, useMemo, useRef, useState } from "react";
import Icon from "../Icon/Icon";
import usePlugin from "../../Hooks/usePlugin";
import useStore from "../../Hooks/useStore";
import { LocalMusicFile } from "src/Types/Interfaces";

/** How many songs the results list shows at most */
const MAX_RESULTS = 20;

/**
 * How long the results stay open after the search box loses focus, so a click on a result still lands.
 */
const CLOSE_DELAY = 100;

const ACTIVE_CLASS = "minstrel-songlist-right-search--active";

/**
 * Whether a song's title, artist, album or file name contains the query.
 * @param query already lowercased
 */
function songMatches(song: LocalMusicFile, query: string): boolean {
	return [song.title, song.artist, song.album, song.fileName].some((text) =>
		text?.toLowerCase().includes(query)
	);
}

/**
 * Searches the playing playlist. Arrow keys move through the results, Enter or a click plays one.
 */
const Search = () => {
	const plugin = usePlugin();
	const tracks = useStore(plugin.library.tracks);
	const [query, setQuery] = useState("");
	const [selectedIndex, setSelectedIndex] = useState(0);
	const selectedResultRef = useRef<HTMLDivElement>(null);

	const trimmedQuery = query.trim().toLowerCase();
	const results = useMemo(
		() =>
			trimmedQuery
				? tracks
						.filter((song) => songMatches(song, trimmedQuery))
						.slice(0, MAX_RESULTS)
				: [],
		[tracks, trimmedQuery]
	);

	// A new query starts at the first result
	useEffect(() => {
		setSelectedIndex(0);
	}, [query]);

	// Keep the selected result visible while moving through the list with the arrow keys
	useEffect(() => {
		selectedResultRef.current?.scrollIntoView({ block: "nearest" });
	}, [selectedIndex]);

	const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
		// While composing text (such as Chinese or Japanese), these keys belong to the input method
		if (results.length === 0 || event.nativeEvent.isComposing) {
			return;
		}
		// The results can shrink without the query changing, when the playlist is re-indexed
		const current = Math.min(selectedIndex, results.length - 1);
		switch (event.key) {
			case "ArrowUp":
				// Keep the text cursor where it is
				event.preventDefault();
				setSelectedIndex(Math.max(current - 1, 0));
				break;
			case "ArrowDown":
				event.preventDefault();
				setSelectedIndex(Math.min(current + 1, results.length - 1));
				break;
			case "Enter":
				plugin.player.playTrack(results[current].fullPath);
				break;
		}
	};

	return (
		<div className="minstrel-songlist-right-search">
			<Icon name="search" />
			<input
				type="text"
				className="minstrel-songlist-right-search-input"
				placeholder="Search"
				value={query}
				onChange={(event) => setQuery(event.target.value)}
				onFocus={(event) => event.target.addClass(ACTIVE_CLASS)}
				onBlur={(event) => {
					const input = event.target;
					window.setTimeout(() => input.removeClass(ACTIVE_CLASS), CLOSE_DELAY);
				}}
				onKeyDown={onKeyDown}
			/>
			<div className="minstrel-songlist-right-search-results">
				{!trimmedQuery && (
					<div className="minstrel-songlist-right-search-results-message">
						Start typing for results...
					</div>
				)}
				{trimmedQuery && results.length === 0 && (
					<div className="minstrel-songlist-right-search-results-message">
						No results found
					</div>
				)}
				{results.map((song, index) => (
					<div
						key={song.fullPath}
						ref={index === selectedIndex ? selectedResultRef : undefined}
						className={
							index === selectedIndex
								? "minstrel-songlist-right-search-results-result minstrel-songlist-right-search-results-result--selected"
								: "minstrel-songlist-right-search-results-result"
						}
						onClick={() => plugin.player.playTrack(song.fullPath)}
					>
						<div className="minstrel-songlist-right-search-results-result-line1">
							{song.title}
						</div>
						<div className="minstrel-songlist-right-search-results-result-line2">
							{song.artist}
						</div>
					</div>
				))}
			</div>
		</div>
	);
};

export default Search;

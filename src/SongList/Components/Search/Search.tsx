import React, { useEffect, useMemo, useState, useRef } from "react";
import Icon from "../Icon/Icon";
import usePlugin from "../../Hooks/usePlugin";
import useStore from "../../Hooks/useStore";

const Search = () => {
	const plugin = usePlugin();
	const tracks = useStore(plugin.library.tracks);
	const [query, setQuery] = useState("");
	const [selectedResultIndex, setSelectedResultIndex] = useState(0);
	const resultsDiv = useRef<HTMLDivElement>(null);

	const searchResult = useMemo(
		() =>
			query.trim().length === 0
				? []
				: tracks
						.filter(
							(song) =>
								(song.title &&
									song.title
										.toLowerCase()
										.indexOf(query.toLowerCase()) > -1) ||
								(song.artist &&
									song.artist
										.toLowerCase()
										.indexOf(query.toLowerCase()) > -1) ||
								(song.album &&
									song.album
										.toLowerCase()
										.indexOf(query.toLowerCase()) > -1) ||
								song.fileName
									.toLowerCase()
									.indexOf(query.toLowerCase()) > -1
						)
						.slice(0, 20),
		[tracks, query]
	);

	/**
	 * When query changes, reset selected index to 0
	 */
	useEffect(() => {
		setSelectedResultIndex(0);
	}, [query, setSelectedResultIndex]);

	return (
		<div className="minstrel-songlist-right-search">
			<Icon name="search" />
			<input
				type="text"
				className="minstrel-songlist-right-search-input"
				placeholder="Search"
				value={query}
				onChange={(e) => setQuery(e.target.value)}
				onFocus={(e) => {
					e.target.addClass(
						"minstrel-songlist-right-search--active"
					);
				}}
				onBlur={(e) => {
					// Need to delay this so the click event can be picked up first
					setTimeout(
						() =>
							e.target.removeClass(
								"minstrel-songlist-right-search--active"
							),
						100
					);
				}}
				onKeyUp={(e) => {
					if (searchResult.length > 0) {
						switch (e.key) {
							case "ArrowUp":
								if (selectedResultIndex > 0) {
									setSelectedResultIndex(
										selectedResultIndex - 1
									);

									if (selectedResultIndex + 1 > 5) {
										resultsDiv?.current?.scrollTo({
											top:
												(selectedResultIndex + 1 - 5) *
												60,
										});
									} else {
										resultsDiv?.current?.scrollTo({
											top: 0,
										});
									}
								}
								break;
							case "ArrowDown":
								if (
									selectedResultIndex <
									searchResult.length - 1
								) {
									setSelectedResultIndex(
										selectedResultIndex + 1
									);
									// If we're beyond 6 results (index 5), move the scrollbar. Each element is around 60px;
									if (selectedResultIndex + 1 > 5) {
										resultsDiv?.current?.scrollTo({
											// We're doing - 5 here because we want to align with the element that would be at the top
											// if the selected element is at the bottom of the view.
											top:
												(selectedResultIndex + 1 - 5) *
												60,
										});
									}
								}
								break;
							case "Enter":
								plugin.player.playTrack(
									searchResult[selectedResultIndex].fullPath
								);
								break;
						}
					}
				}}
			/>
			<div
				className="minstrel-songlist-right-search-results"
				ref={resultsDiv}
			>
				{query.trim() !== "" && searchResult.length === 0 && (
					<div className="minstrel-songlist-right-search-results-message">
						No results found
					</div>
				)}
				{query.trim() === "" && (
					<div className="minstrel-songlist-right-search-results-message">
						Start typing for results...
					</div>
				)}
				{searchResult.map((song, index) => (
					<div
						key={song.fullPath}
						className={`minstrel-songlist-right-search-results-result ${
							selectedResultIndex === index &&
							"minstrel-songlist-right-search-results-result--selected"
						}`}
						onClick={() =>
							plugin.player.playTrack(song.fullPath)
						}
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

import { AbstractInputSuggest, App, TFile, TFolder, setIcon } from "obsidian";
import { suggestSources } from "src/Utils/sources";

export interface SourceSuggestOptions {
	/** Whether to suggest songs too, below the folders */
	includeSongs: boolean;
}

/**
 * Suggests vault folders, and optionally songs, for a text field that holds a path.
 */
export class SourceSuggest extends AbstractInputSuggest<TFolder | TFile> {
	textInputEl: HTMLInputElement;
	private options: SourceSuggestOptions;

	constructor(
		app: App,
		textInputEl: HTMLInputElement,
		options: SourceSuggestOptions
	) {
		super(app, textInputEl);
		this.textInputEl = textInputEl;
		this.options = options;
	}

	getSuggestions(query: string): (TFolder | TFile)[] {
		return suggestSources(this.app, query, this.options.includeSongs);
	}

	renderSuggestion(source: TFolder | TFile, el: HTMLElement): void {
		el.addClass("minstrel-source-suggestion");
		setIcon(
			el.createSpan({ cls: "minstrel-source-suggestion-icon" }),
			source instanceof TFolder ? "folder" : "music"
		);
		el.createSpan({ text: source.path });
	}

	selectSuggestion(source: TFolder | TFile): void {
		this.textInputEl.value = source.path;
		this.textInputEl.trigger("input");
		this.close();
	}
}

import { Setting } from "obsidian";

export interface LabeledSliderOptions {
	min: number;
	max: number;
	step: number;
	value: number;
	/** The text shown next to the slider, such as "80%" or "0.5 s" */
	format: (value: number) => string;
	onChange: (value: number) => void;
}

/**
 * Adds a slider that shows its value next to it. Obsidian's own sliders only show it while dragging.
 */
export function addLabeledSlider(setting: Setting, options: LabeledSliderOptions) {
	const label = setting.controlEl.createSpan({ cls: "minstrel-volume-label" });
	const showValue = (value: number) => label.setText(options.format(value));

	setting.addSlider((component) =>
		component
			.setLimits(options.min, options.max, options.step)
			.setValue(options.value)
			.onChange((value) => {
				options.onChange(value);
				showValue(value);
			})
	);
	showValue(options.value);
}

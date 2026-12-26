/** Orders names alphabetically whatever their case, with "Act 2" before "Act 10" */
const nameCollator = new Intl.Collator(undefined, { numeric: true });

/**
 * A copy of the list in alphabetical order, for menus. The settings keep the order things were added in.
 */
export function sortByName<T extends { name: string }>(list: T[]): T[] {
	return [...list].sort((a, b) => nameCollator.compare(a.name, b.name));
}

/**
 * Whether two names are the same to the user, who may type them in a note button: ignores case and
 * surrounding spaces.
 */
export function isSameName(a: string, b: string): boolean {
	return a.trim().toLowerCase() === b.trim().toLowerCase();
}

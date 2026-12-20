import { useEffect, useState } from "react";
import Store from "src/Utils/Store";

/**
 * The current value of a store, re-rendering the component when it changes.
 */
function useStore<T>(store: Store<T>): T {
	const [value, setValue] = useState<T>(() => store.get());

	useEffect(() => {
		setValue(store.get());
		return store.subscribe(setValue);
	}, [store]);

	return value;
}

export default useStore;

/** Test helper: runes are compiled only in .svelte.ts files. */
export function reactive<T extends object>(value: T): T {
    const state = $state(value)
    return state
}

export function effectRoot(run: () => void): () => void {
    return $effect.root(run)
}

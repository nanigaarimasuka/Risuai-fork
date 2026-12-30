import type { loreBook } from '../storage/database.svelte'

/**
 * The entries that may enter the prompt: those with an insert order above the
 * cutoff of the character. Without a cutoff all of them may.
 */
export function aboveLoreCutoff(lore: loreBook[], cutoff?: number | null): loreBook[] {
    if (typeof cutoff !== 'number') return lore
    return lore.filter((book) => book.insertorder > cutoff)
}

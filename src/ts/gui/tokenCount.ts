import { tokenizeAccurate } from "../tokenizer"

/** How long typing must pause before a text is counted again. */
const TYPING_PAUSE_MS = 300

/**
 * Counts the tokens of a text being edited, for a Svelte effect that returns
 * the result as its cleanup.
 *
 * Counting parses and encodes the whole text, and the token cache keeps every
 * text it counted, so counting on each key slowed typing down and filled the
 * cache with half-typed copies. The first count of an editor runs at once.
 */
export function countEditedTokens(text: string, isFirst: boolean, onCount: (tokens: number) => void) {
    let outdated = false
    const timer = setTimeout(async () => {
        const tokens = await tokenizeAccurate(text ?? '')
        if (!outdated) {
            onCount(tokens)
        }
    }, isFirst ? 0 : TYPING_PAUSE_MS)
    return () => {
        outdated = true
        clearTimeout(timer)
    }
}

import { LRUMap } from 'mnemonist'
import { getTokenizerKey, tokenize } from '../tokenizer'
import { hasMacro, risuChatParser } from '../parser/parser.svelte'
import { getCurrentCharacter, getCurrentChat } from '../storage/database.svelte'

/** How long typing must pause before a changed text is counted. */
const TYPING_PAUSE_MS = 300
/** How long counting may go on before the page gets its turn. */
const SLICE_MS = 5
const MAX_KEPT_COUNTS = 5000

const newMap = () => new LRUMap<string, number>(MAX_KEPT_COUNTS)

// The counts stay when a list is closed, so that it shows its total at once
// when it is opened again. A text with macros is kept as it was last counted:
// what they give may change, so it is counted again behind the shown total.
const kept = { tokenizer: '', place: '', counts: newMap(), withMacros: newMap(), running: new Map<string, Promise<number>>() }

function keptCounts() {
    const tokenizer = getTokenizerKey()
    const place = `${getCurrentCharacter()?.chaId} ${getCurrentChat()?.id}`
    if (kept.tokenizer !== tokenizer) {
        kept.tokenizer = tokenizer
        kept.counts = newMap()
        kept.place = ''
    }
    if (kept.place !== place) {
        kept.place = place
        kept.withMacros = newMap()
        kept.running = new Map()
    }
    return { ...kept }
}

let sliceEnd = 0
async function giveWay() {
    if (performance.now() < sliceEnd) return
    await new Promise<void>((resolve) => {
        if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: 200 })
        else setTimeout(resolve, 16)
    })
    sliceEnd = performance.now() + SLICE_MS
}

let last: Promise<unknown> = Promise.resolve()

/** Counts one text after the other, and a text that several lists wait for once. */
function countText(text: string): Promise<number> {
    const { counts, withMacros, running } = keptCounts()
    let count = running.get(text)
    if (!count) {
        count = last.then(async () => {
            await giveWay()
            const macros = hasMacro(text)
            const said = macros ? risuChatParser(text.replace('{{slot}}', ''), { tokenizeAccurate: true }) : text
            const tokens = counts.get(said) ?? await tokenize(said)
            counts.set(said, tokens)
            if (macros) withMacros.set(text, tokens)
            return tokens
        }).finally(() => running.delete(text))
        running.set(text, count)
        last = count.catch(() => {})
    }
    return count
}

/**
 * Adds up the tokens of lorebook texts, for a Svelte effect that returns the
 * result as its cleanup. A total that is known is told before this returns.
 */
export function countLoreTokens(texts: string[], isFirst: boolean, onCount: (tokens: number) => void) {
    const { counts, withMacros } = keptCounts()
    const open: string[] = []
    let done = 0
    let lastKnown = 0
    for (const text of texts) {
        const macros = hasMacro(text)
        const tokens = (macros ? withMacros : counts).get(text)
        lastKnown += tokens ?? NaN
        if (macros || tokens === undefined) open.push(text)
        else done += tokens
    }
    if (!Number.isNaN(lastKnown)) onCount(lastKnown)
    if (open.length === 0) return () => {}

    let outdated = false
    const timer = setTimeout(async () => {
        for (const text of open) {
            done += await countText(text)
            if (outdated) return
        }
        onCount(done)
    }, isFirst ? 0 : TYPING_PAUSE_MS)
    return () => {
        outdated = true
        clearTimeout(timer)
    }
}

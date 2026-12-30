import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({ tokenizer: '', character: 'one', chat: 'first', name: 'Ann', now: 0 }))
const tokenize = vi.hoisted(() => vi.fn(async (text: string) => text.length))
vi.mock('../tokenizer', () => ({ tokenize, getTokenizerKey: () => state.tokenizer }))
vi.mock('../parser/parser.svelte', () => ({
    hasMacro: (text: string) => text.includes('{{'),
    risuChatParser: (text: string) => text.replace('{{user}}', state.name),
}))
vi.mock('../storage/database.svelte', () => ({
    getCurrentCharacter: () => ({ chaId: state.character }),
    getCurrentChat: () => ({ id: state.chat }),
}))
import { countLoreTokens } from './loreTokenCount'

let round = 0
beforeEach(() => {
    vi.useFakeTimers()
    // Another tokenizer forgets the counts of the test before.
    Object.assign(state, { tokenizer: `tokenizer ${++round}`, character: 'one', chat: 'first', name: 'Ann' })
    tokenize.mockClear()
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

function count(texts: string[], isFirst = true) {
    const said: number[] = []
    return { said, stop: countLoreTokens(texts, isFirst, (tokens) => said.push(tokens)) }
}

test('a counted total is there at once and is not counted again', async () => {
    const first = count(['a', 'bcd', ''])
    expect(first.said).toEqual([])
    await vi.advanceTimersByTimeAsync(100)
    expect(first.said).toEqual([4])
    const again = count(['bcd', 'a'])
    expect(again.said).toEqual([4])
    await vi.advanceTimersByTimeAsync(1000)
    expect(again.said).toEqual([4])
    expect(tokenize).toHaveBeenCalledTimes(3)
    expect(count([]).said).toEqual([0])
})

test('lists that wait for the same text count it once', async () => {
    const lists = [count(['a', 'bb']), count(['bb']), count(['a', 'bb', 'bb'])]
    await vi.advanceTimersByTimeAsync(100)
    expect(lists.map((list) => list.said)).toEqual([[3], [2], [5]])
    expect(tokenize.mock.calls.flat().sort()).toEqual(['a', 'bb'])
})

test('a text with macros shows its last count and is counted again behind it', async () => {
    const first = count(['{{user}}', 'x{{slot}}'])
    await vi.advanceTimersByTimeAsync(100)
    expect(first.said).toEqual([4])
    state.name = 'Barbara'
    const again = count(['{{user}}', 'x{{slot}}'])
    expect(again.said).toEqual([4])
    await vi.advanceTimersByTimeAsync(100)
    expect(again.said).toEqual([4, 8])
    // What it gave for one chat says nothing about another.
    for (const other of [{ chat: 'second' }, { character: 'two' }]) {
        Object.assign(state, other)
        const elsewhere = count(['{{user}}'])
        expect(elsewhere.said).toEqual([])
        await vi.advanceTimersByTimeAsync(100)
        expect(elsewhere.said).toEqual([7])
    }
})

test('another tokenizer counts anew, also in the middle of a count', async () => {
    let finish = (_: number) => {}
    tokenize.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const before = count(['a'])
    await vi.advanceTimersByTimeAsync(100)
    state.tokenizer = `another ${round}`
    const after = count(['a'])
    finish(50)
    await vi.advanceTimersByTimeAsync(100)
    expect([before.said, after.said]).toEqual([[50], [1]])
    expect(count(['a']).said).toEqual([1])
})

test('an edit waits for a pause, and a stopped count says nothing', async () => {
    const typed = count(['a'], false)
    await vi.advanceTimersByTimeAsync(299)
    expect(tokenize).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(50)
    expect(typed.said).toEqual([1])

    const early = count(['bb'])
    early.stop()
    await vi.advanceTimersByTimeAsync(100)
    expect(tokenize).toHaveBeenCalledTimes(1)

    let finish = (_: number) => {}
    tokenize.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const late = count(['ccc', 'dddd'])
    await vi.advanceTimersByTimeAsync(100)
    late.stop()
    finish(3)
    await vi.advanceTimersByTimeAsync(100)
    expect(late.said).toEqual([])
    expect(tokenize.mock.calls.flat()).toEqual(['a', 'ccc'])
    // What was counted by then is kept.
    expect(count(['ccc']).said).toEqual([3])
})

test('counting lets the page have its turn every few milliseconds', async () => {
    vi.spyOn(performance, 'now').mockImplementation(() => state.now)
    state.now = 1e6
    const idle: (() => void)[] = []
    const options: unknown[] = []
    vi.stubGlobal('requestIdleCallback', (go: () => void, how: unknown) => { idle.push(go); options.push(how) })
    tokenize.mockImplementation(async (text) => { state.now += 2; return text.length })
    const list = count(['a', 'bb', 'ccc', 'dddd', 'eeeee'])
    await vi.advanceTimersByTimeAsync(0)
    expect([idle.length, tokenize.mock.calls.length]).toEqual([1, 0])
    idle[0]()
    await vi.advanceTimersByTimeAsync(0)
    expect([idle.length, tokenize.mock.calls.length]).toEqual([2, 3])
    idle[1]()
    await vi.advanceTimersByTimeAsync(0)
    expect([idle.length, list.said]).toEqual([2, [15]])
    expect(options[0]).toEqual({ timeout: 200 })
    tokenize.mockImplementation(async (text) => text.length)
    vi.mocked(performance.now).mockRestore()
})

test('a failed text does not stop the texts of other lists', async () => {
    const failed = vi.fn()
    process.once('unhandledRejection', failed)
    tokenize.mockRejectedValueOnce(new Error('no tokenizer'))
    const [bad, good] = [count(['a']), count(['bb'])]
    await vi.advanceTimersByTimeAsync(100)
    expect([bad.said, good.said]).toEqual([[], [2]])
    const again = count(['a'])
    await vi.advanceTimersByTimeAsync(100)
    expect(again.said).toEqual([1])
})

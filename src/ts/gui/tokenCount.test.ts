import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const tokenizeAccurate = vi.hoisted(() => vi.fn(async (text: string) => text.length))
vi.mock('../tokenizer', () => ({ tokenizeAccurate }))
import { countEditedTokens } from './tokenCount'

beforeEach(() => { vi.useFakeTimers(); tokenizeAccurate.mockClear() })
afterEach(() => { vi.useRealTimers() })

test('typing counts only the text it stops at', async () => {
    const counts: number[] = []
    let stop = countEditedTokens('a', true, (n) => counts.push(n))
    await vi.advanceTimersByTimeAsync(0)
    for (const text of ['ab', 'abc', 'abcd']) {
        stop()
        stop = countEditedTokens(text, false, (n) => counts.push(n))
        await vi.advanceTimersByTimeAsync(100)
    }
    expect(counts).toEqual([1])
    await vi.advanceTimersByTimeAsync(300)
    expect(counts).toEqual([1, 4])
    expect(tokenizeAccurate).toHaveBeenCalledTimes(2)
})

test('a closed editor gets no late count', async () => {
    let finish = (_: number) => {}
    tokenizeAccurate.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const onCount = vi.fn()
    const stop = countEditedTokens('a', true, onCount)
    await vi.advanceTimersByTimeAsync(0)
    stop()
    finish(1)
    await vi.advanceTimersByTimeAsync(0)
    expect(onCount).not.toHaveBeenCalled()
})

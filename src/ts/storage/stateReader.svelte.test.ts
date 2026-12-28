import { expect, test } from 'vitest'
import { readState } from './stateReader.svelte'

const sample = () => ({
    b: 1, a: 'text', none: undefined, nil: null, 10: 'number key', 2: 'sorted first',
    list: [1, undefined, { deep: ['x', { y: true }] }, null],
    when: new Date(0), bytes: new Uint8Array([1, 2]),
    empty: {}, emptyList: [] as string[],
})

test('gives the same JSON as state never read before', () => {
    const state = $state(sample())
    expect(JSON.stringify(readState(state))).toBe(JSON.stringify(sample()))
})

test('sees values changed, added, moved and deleted after the state was made', () => {
    const state = $state<any>({ ...sample(), gone: 1, rows: [{ n: 1 }, { n: 2 }, { n: 3 }] })
    state.a = 'changed'
    state.list[2].deep[1].y = { now: 'object' }
    state.added = { more: [1] }
    delete state.gone
    state.rows.splice(1, 1)
    state.rows.push({ n: 4 })
    state.rows.reverse()
    state.list.length = 3
    expect(JSON.stringify(readState(state))).toBe(JSON.stringify(state))
    expect(readState(state).rows).toEqual([{ n: 4 }, { n: 3 }, { n: 1 }])
})

test('keeps a key named __proto__ and leaves the original alone', () => {
    const source = JSON.parse('{"__proto__":{"x":1},"a":[1]}')
    const copy = readState(source)
    expect(JSON.stringify(copy)).toBe(JSON.stringify(source))
    copy.a.push(2)
    expect(source.a).toEqual([1])
})

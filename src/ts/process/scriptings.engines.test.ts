import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ created: 0, closed: 0 }))

vi.mock('wasmoon', () => ({
    LuaFactory: class {
        async mountFile() {}
        async createEngine() {
            const id = ++mocks.created
            const values = new Map<string, unknown>()
            return {
                global: {
                    set: (name: string, value: unknown) => values.set(name, value),
                    get: (name: string) => values.get(name),
                    close: () => { mocks.closed++ },
                },
                // stands in for a script that changes the text and counts its runs
                doString: async (code: string) => {
                    let runs = 0
                    if (!code.includes('no listener')) {
                        const register = values.get('__registerEditListener') as (type: string) => void
                        register('editDisplay')
                    }
                    values.set('callListenMain', async (_mode: string, _id: string, text: string) => `${text}|${id}:${++runs}`)
                },
            }
        }
    },
}))
vi.mock('../stores.svelte', () => ({}))
vi.mock('../globalApi.svelte', () => ({}))
vi.mock('../alert', () => ({}))
vi.mock('../storage/database.svelte', () => ({ getCurrentCharacter: () => ({}), getCurrentChat: () => ({ message: [] }) }))
vi.mock('../parser/parser.svelte', () => ({}))
vi.mock('../parser/chatVar.svelte', () => ({ getChatVar: vi.fn(), setChatVar: vi.fn() }))
vi.mock('./modules', () => ({ getModuleTriggers: () => [] }))
vi.mock('./request/request', () => ({}))
vi.mock('./stableDiff', () => ({}))
vi.mock('./files/inlays', () => ({}))
vi.mock('./lorebook.svelte', () => ({}))
vi.mock('../tokenizer', () => ({}))
vi.mock('../util', () => ({}))

import { runLuaEditTrigger } from './scriptings'

const character = (...codes: string[]) => ({
    type: 'simple', customscript: [], chaId: 'c',
    triggerscript: codes.map((code) => ({ effect: [{ type: 'triggerlua', code }] })),
}) as never

describe('Lua engines', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response('')))
    })

    it('keeps one engine for each script that runs in turn', async () => {
        expect(await runLuaEditTrigger(character('a', 'b'), 'editdisplay', 'x')).toBe('x|1:1|2:1')
        expect(await runLuaEditTrigger(character('a', 'b'), 'editdisplay', 'y')).toBe('y|1:2|2:2')
        expect(mocks).toEqual({ created: 2, closed: 0 })
    })

    it('remembers for each script whether it listens', async () => {
        for (const run of [1, 2]) {
            const text = await runLuaEditTrigger(character('listens', 'no listener'), 'editdisplay', 'x')
            expect(text).toBe(`x|3:${run}`)
        }
        expect(mocks).toEqual({ created: 4, closed: 0 })
    })

    it('closes the oldest engines', async () => {
        const codes = Array.from({ length: 20 }, (_, i) => `script ${i}`)
        await runLuaEditTrigger(character(...codes), 'editdisplay', 'x')
        expect(mocks.created).toBe(24)
        expect(mocks.closed).toBe(24 - 9)
    })
})

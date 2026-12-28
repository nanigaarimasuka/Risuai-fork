import { flushSync } from "svelte"
import { describe, expect, it } from "vitest"
import type { Database } from "./database.svelte"
import { watchDatabase } from "./changeWatch.svelte"
import { effectRoot, reactive } from "./changeWatchTestState.svelte"

function start(messages = 200) {
    const db = reactive({
        temperature: 1,
        nested: { a: { b: 1 } },
        modules: [{ name: 'm', lorebook: [{ key: 'k' }] }],
        botPresets: [], loadouts: [], plugins: [], pluginCustomStorage: {},
        characters: ['a', 'b'].map((chaId) => ({
            chaId, name: chaId, globalLore: [{ key: 'x', content: 'y' }],
            chats: [0, 1].map((n) => ({
                id: chaId + n, note: '',
                message: Array.from({ length: messages }, (_, i) => ({ role: 'user', data: 'text ' + i })),
            })),
        })),
    }) as any
    const selected = reactive({ index: 0 })
    const seen: string[] = []
    const stop = effectRoot(() => watchDatabase(() => db as Database, () => selected.index, {
        list: (key) => seen.push(key),
        settings: () => seen.push('settings'),
        character: (index) => seen.push('character ' + index),
        chat: (index, chatIndex) => seen.push(`chat ${index}.${chatIndex}`),
    }))
    flushSync()
    const after = (change: () => void) => {
        seen.length = 0
        change()
        flushSync()
        return [...new Set(seen)]
    }
    return { db, selected, after, seen, stop }
}

describe('watchDatabase', () => {
    it('reports everything once at the start', () => {
        const { seen, stop } = start()
        expect(new Set(seen)).toEqual(new Set(['botPresets', 'modules', 'loadouts', 'plugins', 'pluginCustomStorage', 'settings', 'character 0', 'chat 0.0', 'chat 0.1']))
        stop()
    })

    it('reports only the part that changed', () => {
        const { db, selected, after, stop } = start()
        const chat = db.characters[0].chats[0]
        expect(after(() => { db.temperature = 2 })).toEqual(['settings'])
        expect(after(() => { db.nested.a.b = 2 })).toEqual(['settings'])
        expect(after(() => { db.newSetting = 1 })).toEqual(['settings'])
        expect(after(() => { db.modules[0].lorebook[0].key = 'z' })).toEqual(['modules'])
        expect(after(() => { db.characters[0].globalLore[0].content = 'z' })).toEqual(['character 0'])
        expect(after(() => { db.characters[0].globalLore.push({ key: 'n' }) })).toEqual(['character 0'])
        expect(after(() => { chat.message[3].data = 'z' })).toEqual(['chat 0.0'])
        expect(after(() => { chat.message[3] = { role: 'user', data: 'new' } })).toEqual(['chat 0.0'])
        expect(after(() => { chat.message[3].data = 'again' })).toEqual(['chat 0.0'])
        expect(after(() => { chat.message.pop() })).toEqual(['chat 0.0'])
        expect(after(() => { chat.note = 'z' })).toEqual(['chat 0.0'])
        expect(after(() => { db.characters[0].chats[1].message.at(-1).data = 'z' })).toEqual(['chat 0.1'])
        expect(after(() => { db.characters[0].chats.push({ id: 'n', message: [] }) })).toEqual(['character 0', 'chat 0.0', 'chat 0.1', 'chat 0.2'])
        expect(after(() => { db.characters[0].chats[2].message.push({ role: 'user', data: 'first' }) })).toEqual(['chat 0.2'])
        expect(after(() => { db.characters[0].chats[0] = { id: 'r', message: [{ data: '1' }] } })).toEqual(['chat 0.0'])
        expect(after(() => { db.characters[0].chats[0].message[0].data = '2' })).toEqual(['chat 0.0'])
        expect(after(() => { selected.index = 1 })).toEqual(['character 1', 'chat 1.0', 'chat 1.1'])
        expect(after(() => { selected.index = -1 })).toEqual(['settings'])
        expect(after(() => { selected.index = 1 })).toEqual(['character 1', 'chat 1.0', 'chat 1.1'])
        expect(after(() => { db.characters[1].chats[0].message = [] })).toEqual(['chat 1.0'])
        stop()
    })

    it('keeps watching messages added past a group', () => {
        const { db, after, stop } = start(60)
        const messages = db.characters[0].chats[0].message
        for (let i = 60; i < 200; i++) {
            expect(after(() => { messages.push({ role: 'char', data: '' }) })).toEqual(['chat 0.0'])
            expect(after(() => { messages[i].data += 'piece' })).toEqual(['chat 0.0'])
        }
        expect(after(() => { messages[0].data = 'z' })).toEqual(['chat 0.0'])
        expect(after(() => { messages.length = 10 })).toEqual(['chat 0.0'])
        expect(after(() => { messages[9].data = 'z' })).toEqual(['chat 0.0'])
        stop()
    })

    it('does not reread the chat for each piece of a streamed reply', () => {
        const { db, seen, after, stop } = start(6400)
        const message = db.characters[0].chats[0].message.at(-1)
        after(() => { message.data += 'piece' })
        expect(seen.length).toBe(1)
        stop()
    })
})

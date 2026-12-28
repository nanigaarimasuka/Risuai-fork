import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { applySavePatch, patchFile } from "../../../server/node/savePatch.cjs"
import { createSavePatch, encodeSavePatch, SavePatcher, sha256Hex, type SaveLayout } from "./savePatch"

const bytes = (text: string) => new TextEncoder().encode(text)
const layout = (blocks: Record<string, string | Uint8Array>): SaveLayout => ({
    headerBytes: 4,
    blocks: Object.entries(blocks).map(([name, value]) => ({ name, bytes: typeof value === 'string' ? bytes(value) : value })),
})
const file = (save: SaveLayout) => Buffer.concat([bytes('HEAD'), ...save.blocks.map((block) => block.bytes)])

describe('createSavePatch', () => {
    const roundTrip = (before: SaveLayout, after: SaveLayout) => {
        const patch = createSavePatch(before, after)
        expect(applySavePatch(file(before), Buffer.from(encodeSavePatch(patch)))).toEqual(file(after))
        return patch
    }

    it('sends only the changed middle of a block', () => {
        const patch = roundTrip(layout({ a: 'settings', b: 'one two three' }), layout({ a: 'settings', b: 'one 2 three' }))
        expect(patch.addedBytes).toBe(1)
    })

    it('handles added, removed, moved, grown, shrunk and unchanged blocks', () => {
        const big = bytes('x'.repeat(5000))
        const saves = [
            layout({ a: '1', b: big, c: 'tail' }),
            layout({ a: '1', b: big, c: 'tail' }),
            layout({ a: '', b: big, d: 'new', c: 'tail' }),
            layout({ c: 'tail tail', b: big }),
            layout({ c: 'tail', b: bytes('x'.repeat(4999)) }),
            layout({}),
            layout({ a: 'aaaa' }),
            layout({ a: 'aa' }),
        ]
        for (const before of saves) for (const after of saves) roundTrip(before, after)
        expect(roundTrip(saves[0], saves[1]).addedBytes).toBe(0)
    })

    it('sends far apart changes of one block separately', () => {
        // As a turn does: a date before the messages, a reply after thousands
        // of them, and counters behind.
        const messages = Array.from({ length: 3000 }, (_, i) => ({ role: i % 2 ? 'char' : 'user', data: '말 ' + (i * 7919) % 1000, time: 1700000000000 + i }))
        const character = (date: number, extra: object[], count: number) => JSON.stringify({ name: 'a', lastDate: date, chats: [{ message: [...messages, ...extra], note: '' }, { message: messages.slice(0, 500) }], count })
        const patch = roundTrip(layout({ a: character(1000, [], 1) }), layout({ a: character(2000, [{ role: 'user', data: '안녕' }, { role: 'char', data: '답'.repeat(900) }], 2) }))
        expect(patch.addedBytes).toBeLessThan(6000)
        const removed = roundTrip(layout({ a: character(1, [{ role: 'char', data: '답'.repeat(900) }], 1) }), layout({ a: character(2, [], 2) }))
        expect(removed.addedBytes).toBeLessThan(300)
    })

    it('rebuilds random changes', () => {
        let seed = 5
        const random = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n
        let text = '가나다라 {"a":1}'.repeat(50)
        let before = layout({ a: text, b: 'end' })
        for (let i = 0; i < 300; i++) {
            const at = random(text.length)
            text = text.slice(0, at) + (random(2) ? '새 글' : '') + text.slice(at + random(8))
            const after = layout({ a: text, b: 'end' + random(3) })
            roundTrip(before, after)
            before = after
        }
    })
})

describe('applySavePatch', () => {
    it('refuses parts outside the file and bytes that do not add up', () => {
        const body = (parts: unknown, extra = '') => {
            const json = Buffer.from(typeof parts === 'string' ? parts : JSON.stringify(parts))
            const length = Buffer.alloc(4)
            length.writeUInt32LE(json.length)
            return Buffer.concat([length, json, Buffer.from(extra)])
        }
        const stored = Buffer.from('stored')
        expect(applySavePatch(stored, body([{ copy: [0, 6] }]))).toEqual(stored)
        for (const bad of [body([{ copy: [0, 7] }]), body([{ copy: [-1, 2] }]), body([{ copy: [3, 2] }]), body([{ add: 3 }], 'ab'),
            body([{ add: 1 }], 'ab'), body([{}]), body([null]), body({}), body('{'), Buffer.alloc(2), Buffer.from([255, 0, 0, 0])]) {
            expect(applySavePatch(stored, bad)).toBeNull()
        }
    })
})

describe('SavePatcher', () => {
    let folder = ''
    beforeEach(async () => { folder = await mkdtemp(join(tmpdir(), 'savepatch-')) })
    afterEach(async () => { await rm(folder, { recursive: true, force: true }) })

    function open() {
        const path = join(folder, 'db')
        const sent = { whole: 0, patched: 0, refused: 0 }
        const patcher = new SavePatcher({
            async setItem(_key, value) { sent.whole++; await writeFile(path, value) },
            async patchItem(_key, stored, next, patch) {
                const done = await patchFile(path, stored, next, Buffer.from(patch))
                sent[done ? 'patched' : 'refused']++
                return done
            },
        }, 'db')
        const save = async (after: SaveLayout) => {
            await patcher.save(file(after), after)
            expect(await readFile(path)).toEqual(file(after))
        }
        return { path, sent, save }
    }

    it('sends the whole file once and then changes', async () => {
        const { sent, save } = open()
        const big = 'x'.repeat(1000)
        await save(layout({ a: big + '1' }))
        await save(layout({ a: big + '2' }))
        await save(layout({ a: big + '23', b: 'new' }))
        expect(sent).toEqual({ whole: 1, patched: 2, refused: 0 })
        expect(await readdir(folder)).toEqual(['db'])
    })

    it('sends the whole file when something else wrote or removed it', async () => {
        const { path, sent, save } = open()
        const big = 'x'.repeat(1000)
        await save(layout({ a: big + '1' }))
        await writeFile(path, 'restored backup')
        await save(layout({ a: big + '2' }))
        await rm(path)
        await save(layout({ a: big + '3' }))
        await save(layout({ a: big + '4' }))
        expect(sent).toEqual({ whole: 3, patched: 1, refused: 2 })
    })

    it('sends the whole file after a failed save and for large changes', async () => {
        const calls: string[] = []
        let fail = true
        const patcher = new SavePatcher({
            async setItem() { calls.push('whole'); if (fail) throw new Error('offline') },
            async patchItem() { calls.push('patch'); return true },
        }, 'db')
        const save = (text: string) => patcher.save(file(layout({ a: text })), layout({ a: text }))
        await expect(save('a'.repeat(100))).rejects.toThrow('offline')
        fail = false
        await save('a'.repeat(100))
        await save('b'.repeat(100))
        await save('b'.repeat(99) + 'c')
        expect(calls).toEqual(['whole', 'whole', 'whole', 'patch'])
    })

    it('hashes as the server does', async () => {
        expect(await sha256Hex(bytes('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    })
})

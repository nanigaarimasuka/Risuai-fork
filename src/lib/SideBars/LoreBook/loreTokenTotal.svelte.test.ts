import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import type { loreBook } from 'src/ts/storage/database.svelte'
import { DBState, selectedCharID } from 'src/ts/stores.svelte'
import { tokenize } from 'src/ts/tokenizer'
import LoreAllTokens from './LoreAllTokens.svelte'
import LoreBookSetting from './LoreBookSetting.svelte'

vi.mock('src/ts/stores.svelte', async () => {
    const { store } = await import('./loreTokenTotal.testdata.svelte')
    return { DBState: store, selectedCharID: writable(0) }
})
vi.mock('src/ts/storage/database.svelte', () => ({
    getCurrentCharacter: () => DBState.db.characters[0],
    getCurrentChat: () => DBState.db.characters[0].chats[0],
}))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertError: vi.fn(), alertMd: vi.fn() }))
let moduleLore: loreBook[] = []
vi.mock('src/ts/process/modules', () => ({ getModuleLorebooks: () => moduleLore }))
vi.mock('src/ts/parser/parser.svelte', () => ({ hasMacro: () => false }))
vi.mock('src/ts/tokenizer', () => ({ getTokenizerKey: () => DBState.db.aiModel, tokenize: vi.fn(async (text: string) => text.length) }))
vi.mock('src/ts/process/lorebook.svelte', () => ({}))
vi.mock('src/ts/util', () => ({ sleep: vi.fn(async () => {}), sortableOptions: {} }))
vi.mock('sortablejs/modular/sortable.core.esm.js', () => ({ default: { create: () => ({ destroy() {} }) } }))
vi.mock('src/lib/Others/Help.svelte', () => ({ default: () => {} }))
vi.mock('../../UI/GUI/TextAreaInput.svelte', () => ({ default: () => {} }))

let mounted: ReturnType<typeof mount>
let target: HTMLElement

let round = 0
beforeEach(() => { vi.useFakeTimers(); moduleLore = [] })
afterEach(async () => {
    if (mounted) await unmount(mounted)
    document.body.replaceChildren()
    vi.useRealTimers()
})

const entry = (content: string, extra: Partial<loreBook> = {}): loreBook => ({
    key: content, comment: content, content, mode: 'normal', insertorder: 100,
    alwaysActive: false, secondkey: '', selective: false, ...extra,
})
const folder = (key: string, extra: Partial<loreBook> = {}) => entry(key, { mode: 'folder', content: 'no text', ...extra })
const chat = (id: string, localLore: loreBook[]) => ({ id, localLore })

function show(...characters: object[]) {
    selectedCharID.set(0)
    DBState.db = { characters, aiModel: `model ${++round}` } as never
    target = document.createElement('div')
    document.body.append(target)
    mounted = mount(LoreBookSetting, { target })
}

async function pass(ms: number) {
    flushSync()
    await vi.advanceTimersByTimeAsync(ms)
    flushSync()
}

const text = (element: Element | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim()
const total = () => text(target.querySelector('span.mb-2[title="Total tokens"]') ?? undefined)
const folders = () => [...target.querySelectorAll('span.mr-2[title="Total tokens"]')].map(text)
const click = (name: string) => [...target.querySelectorAll('button')].find((button) => text(button) === name)!.click()

it('shows the tokens of the character, the chat and each folder', async () => {
    show({
        chaId: 'one', chatPage: 0,
        globalLore: [
            entry('a'.repeat(1200)), folder('outer'), entry('bbb', { folder: 'outer' }),
            folder('inner', { folder: 'outer' }), entry('cccc', { folder: 'inner' }), folder('empty'),
        ],
        chats: [chat('first', [entry('dd'), entry('link', { mode: 'child' })])],
    })
    expect(total()).toBe('… Tokens')
    await pass(50)
    expect(total()).toBe('1,207 Tokens')
    expect(folders()).toEqual(['7 Tokens', '0 Tokens'])
    click('Chat')
    flushSync()
    expect(total()).toBe('… Tokens')
    await pass(50)
    expect(total()).toBe('2 Tokens')
    // What was counted stays: neither dots nor another count.
    const counted = vi.mocked(tokenize).mock.calls.length
    click('Character')
    flushSync()
    expect([total(), folders()]).toEqual(['1,207 Tokens', ['7 Tokens', '0 Tokens']])
    click('Chat')
    flushSync()
    expect(total()).toBe('2 Tokens')
    await pass(1000)
    expect(vi.mocked(tokenize).mock.calls.length).toBe(counted)
    click('Settings')
    flushSync()
    expect(total()).toBeUndefined()
})

it('follows edits, moves, removals and another chat or character', async () => {
    show(
        { chaId: 'one', chatPage: 0, globalLore: [folder('f'), entry('bbb', { folder: 'f' }), entry('cc')], chats: [chat('first', []), chat('second', [])] },
        { chaId: 'two', chatPage: 0, globalLore: [entry('dddd')], chats: [chat('third', [])] },
    )
    const lore = DBState.db.characters[0].globalLore
    await pass(50)
    expect([total(), folders()]).toEqual(['5 Tokens', ['3 Tokens']])
    lore[1].content = 'bbbbb'
    await pass(299)
    expect(total()).toBe('5 Tokens')
    await pass(50)
    expect([total(), folders()]).toEqual(['7 Tokens', ['5 Tokens']])
    lore[2].folder = 'f'
    await pass(350)
    expect([total(), folders()]).toEqual(['7 Tokens', ['7 Tokens']])
    lore.splice(1, 1)
    await pass(350)
    expect([total(), folders()]).toEqual(['2 Tokens', ['2 Tokens']])
    selectedCharID.set(1)
    flushSync()
    expect(total()).toBe('… Tokens')
    await pass(50)
    expect([total(), folders()]).toEqual(['4 Tokens', []])
})

it('gives the move button the colours of the remove button', async () => {
    show({ chaId: 'one', chatPage: 0, globalLore: [entry('a')], chats: [chat('first', [])] })
    await pass(50)
    const [move, remove] = [...target.querySelectorAll('.risu-list-row button')].slice(-2)
    expect(move.getAttribute('title')).toBe('Move to chat lorebook')
    const scope = remove.className.split(' ').filter((name) => name.startsWith('svelte-'))
    expect(move.classList.contains('valuer') && remove.classList.contains('valuer')).toBe(true)
    expect(move.className.split(' ').filter((name) => name !== 'mr-1').sort()).toEqual(['valuer', ...scope].sort())
})

it('adds up the character, the chat and the enabled modules beside the title', async () => {
    moduleLore = [entry('eeeee'), folder('module folder')]
    DBState.db = { aiModel: `model ${++round}`, characters: [
        { chaId: 'one', chatPage: 0, globalLore: [entry('a')], chats: [chat('first', [entry('bb')]), { id: 'second' }] },
        { chaId: 'two', chatPage: 0, chats: [chat('third', [])] },
    ] } as never
    selectedCharID.set(0)
    target = document.createElement('div')
    document.body.append(target)
    mounted = mount(LoreAllTokens, { target })
    expect(text(target)).toBe('… Tokens')
    await pass(50)
    expect(text(target)).toBe('8 Tokens')
    DBState.db.characters[0].chatPage = 1
    flushSync()
    expect(text(target)).toBe('6 Tokens')
    selectedCharID.set(1)
    flushSync()
    expect(text(target)).toBe('5 Tokens')
    expect(target.querySelector('span')!.title).toBe('Total tokens of the character, chat and enabled module lorebooks')
})

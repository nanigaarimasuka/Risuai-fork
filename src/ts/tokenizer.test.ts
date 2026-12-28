import { beforeEach, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({
  db: { aiModel: 'custom', customTokenizer: '', currentPluginProvider: 'words', useTokenizerCaching: true } as Record<string, unknown>,
  encoded: [] as string[],
}))

vi.mock(import('./storage/database.svelte'), () => ({ getDatabase: () => state.db, getCurrentCharacter: () => null }) as any)
vi.mock(import('./process/files/inlays'), () => ({ supportsInlayImage: () => false }) as any)
vi.mock(import('./parser/parser.svelte'), () => ({ risuChatParser: (text: string) => text }) as any)
vi.mock(import('./globalApi.svelte'), () => ({ globalFetch: async () => ({ ok: false }) }) as any)
vi.mock(import('./model/modellist'), () => ({ LLMTokenizer: {}, getModelInfo: () => ({ tokenizer: 0 }) }) as any)
vi.mock(import('./plugins/plugins.svelte'), () => {
  const splitBy = (separator: string) => ({
    tokenizer: 'custom',
    tokenizerFunc: async (text: string) => {
      state.encoded.push(text)
      return text.split(separator).map((part) => part.length)
    },
  })
  return { pluginV2: { providerOptions: new Map([['words', splitBy(' ')], ['letters', splitBy('')]]) } } as any
})

import { ChatTokenizer, tokenize, tokenizeNum } from './tokenizer'

beforeEach(() => {
  state.db.currentPluginProvider = 'words'
  state.db.useTokenizerCaching = true
  state.encoded = []
})

test('a text is encoded once while the tokenizer stays the same', async () => {
  expect(await tokenize('one two three')).toBe(3)
  expect(await tokenize('one two three')).toBe(3)
  expect(await new ChatTokenizer(4, 'noName').tokenizeChat({ role: 'user', content: 'one two three' })).toBe(7)
  expect(state.encoded).toEqual(['one two three'])
})

test('another tokenizer counts again', async () => {
  expect(await tokenize('ab cd')).toBe(2)
  state.db.currentPluginProvider = 'letters'
  expect(await tokenize('ab cd')).toBe(5)
  state.db.currentPluginProvider = 'words'
  expect(await tokenize('ab cd')).toBe(2)
})

test('token lists are still returned, and an empty text counts as given', async () => {
  expect(await tokenizeNum('ab c')).toEqual([2, 1])
  expect(await tokenizeNum('ab c')).toEqual([2, 1])
  expect(state.encoded).toEqual(['ab c'])
  expect(await tokenize('')).toBe(1)
})

test('nothing is kept when caching is off', async () => {
  state.db.useTokenizerCaching = false
  await tokenize('x y')
  await tokenize('x y')
  await tokenizeNum('x y')
  expect(state.encoded.length).toBe(3)
})

import { writable } from 'svelte/store'
import { describe, expect, test, vi } from 'vitest'
import { risuChatParser } from '../../parser.svelte'

//#region module mocks

vi.mock(
  import('../../../storage/database.svelte'),
  () =>
    ({
      appVer: '1234.5.67',
      getCurrentCharacter: () => ({}),
      getDatabase: () => ({}),
    }) as typeof import('../../../storage/database.svelte'),
)

vi.mock(import('../../../globalApi.svelte'), () => ({
  aiWatermarkingLawApplies: () => false,
  getFileSrc: () => Promise.resolve(''),
}))

vi.mock(import('../../../stores.svelte'), () => {
  return {
    DBState: {
      db: {
        characters: [
          {
            chatPage: 0,
            chats: [
              {
                scriptstate: {},
              },
            ],
            defaultVariables: '',
          },
        ],
        globalChatVariables: {},
        templateDefaultVariables: '',
      },
    },
    selIdState: {
      selId: 0,
    },
    selectedCharID: writable(0),
  } as typeof import('../../../stores.svelte')
})

//#endregion

describe('text without macros', () => {
  test.each(['', 'plain 글 😀\n', 'a { b } # c }} d {', '<userx> <char', '}}{ {'])('stays as it is: %j', (text) => {
    expect(risuChatParser(text)).toBe(text)
  })

  test('is kept around macros', () => {
    expect(risuChatParser('앞 # {x} {{calc::1+2}} }} 뒤 { # 끝')).toBe('앞 # {x} 3 }} 뒤 { # 끝')
  })

  test('still finds the short forms', () => {
    expect(risuChatParser('{#unknown#}')).toBe('{#unknown#}')
    // The tag is read as a macro; one in capitals has no value.
    expect(risuChatParser('<BOT>')).toBe('{{BOT}}')
  })
})

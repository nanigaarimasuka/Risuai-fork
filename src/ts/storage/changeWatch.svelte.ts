import type { Chat, Database } from "./database.svelte"

/**
 * Watches the database for changes that must be saved.
 *
 * A Svelte effect reruns when a value it read changes, and it then reads all
 * of its values again. One effect over a whole character would therefore walk
 * every message of every chat for each piece of a streamed reply. The work is
 * split into nested effects, so a change rereads only the part it is in, and
 * values are read in place instead of being copied.
 */

/** Messages read by one effect: a streamed reply rereads at most this many. */
const MESSAGES_PER_EFFECT = 64

/** Reads every nested value, so the running effect reruns when one changes. */
export function readDeep(value: unknown): void {
    if (value === null || typeof value !== 'object') {
        return
    }
    if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) {
            readDeep(value[i])
        }
        return
    }
    for (const key of Object.keys(value)) {
        readDeep((value as Record<string, unknown>)[key])
    }
}

/** Calls onChange now and whenever anything under a key of target changes. */
function watchKeys(target: () => object | null | undefined, skip: readonly string[], onChange: () => void) {
    $effect(() => {
        const object = target()
        if (!object) {
            return
        }
        onChange()
        for (const key of Object.keys(object)) {
            if (skip.includes(key)) {
                continue
            }
            $effect(() => {
                readDeep((object as Record<string, unknown>)[key])
                onChange()
            })
        }
    })
}

function watchMessages(chat: Chat, onChange: () => void) {
    $effect(() => {
        const messages = chat.message
        onChange()
        if (!Array.isArray(messages)) {
            return
        }
        // Only the number of groups is read here: a message added to the last
        // group does not set up the others again.
        const groups = $derived(Math.max(1, Math.ceil(messages.length / MESSAGES_PER_EFFECT)))
        $effect(() => {
            const count = groups
            for (let group = 0; group < count; group++) {
                const start = group * MESSAGES_PER_EFFECT
                const isLast = group === count - 1
                $effect(() => {
                    // The groups before the last one are full. Reading the
                    // length there would rerun them for every new message.
                    const end = isLast ? messages.length : start + MESSAGES_PER_EFFECT
                    for (let i = start; i < end; i++) {
                        readDeep(messages[i])
                    }
                    onChange()
                })
            }
        })
    })
}

function watchChats(chats: () => Chat[] | null | undefined, onListChange: () => void, onChatChange: (chatIndex: number) => void) {
    $effect(() => {
        const list = chats()
        onListChange()
        if (!Array.isArray(list)) {
            return
        }
        const count = list.length
        for (let i = 0; i < count; i++) {
            const onChange = () => onChatChange(i)
            $effect(() => {
                const chat = list[i]
                onChange()
                if (!chat) {
                    return
                }
                watchKeys(() => chat, ['message'], onChange)
                watchMessages(chat, onChange)
            })
        }
    })
}

/** Lists saved on their own, each only when it changed. */
export const separatelySavedKeys = ['botPresets', 'modules', 'loadouts', 'plugins', 'pluginCustomStorage'] as const
export type SeparatelySavedKey = typeof separatelySavedKeys[number]

/**
 * Watches the database and the selected character. Call inside an effect root.
 * Each callback also runs once at the start.
 */
export function watchDatabase(db: () => Database, selectedCharacter: () => number, on: {
    list: (key: SeparatelySavedKey) => void
    settings: () => void
    /** Something of the selected character outside its chats, or which chats it has. */
    character: (index: number) => void
    /** One chat of the selected character. */
    chat: (index: number, chatIndex: number) => void
}) {
    for (const key of separatelySavedKeys) {
        $effect(() => {
            readDeep(db()[key])
            on.list(key)
        })
    }
    watchKeys(db, ['characters', ...separatelySavedKeys], on.settings)
    $effect(() => {
        const index = selectedCharacter()
        const character = db().characters?.[index]
        if (!character) {
            // Deleting a character ends by selecting none; that must be saved.
            on.settings()
            return
        }
        const changed = () => on.character(index)
        watchKeys(() => character, ['chats'], changed)
        watchChats(() => character.chats, changed, (chatIndex) => on.chat(index, chatIndex))
    })
}

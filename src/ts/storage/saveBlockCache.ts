/** A save block as the local cache keeps it. */
export type CachedSaveBlock = {
    type: number
    name: string
    /** The block's content as it is in the save file. */
    bytes: Uint8Array
    compression: boolean
}

type CacheStorage = {
    setItem: (key: string, value: CachedSaveBlock) => Promise<unknown>
    removeItem: (key: string) => Promise<unknown>
}

/** How long changed blocks wait for later versions of themselves. */
const WRITE_DELAY = 30_000

export const saveBlockCacheKey = (name: string) => `risuSaveBlock_${name}`

/**
 * Writes save blocks to the local cache, which is read only when a block is
 * missing from the save file. A character with a long chat is a block of
 * megabytes and is saved several times a turn, so only the newest version of
 * each block is written, at most once per WRITE_DELAY. The bytes are those the
 * encoder already holds, so waiting takes no memory.
 */
export class SaveBlockCache {
    private waiting = new Map<string, CachedSaveBlock>()
    private timer: ReturnType<typeof setTimeout> | null = null

    constructor(private storage: CacheStorage) {
        // The page may not come back from the background, on phones above all.
        globalThis.document?.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') {
                void this.flush()
            }
        })
    }

    put(block: CachedSaveBlock) {
        this.waiting.set(block.name, block)
        this.timer ??= setTimeout(() => void this.flush(), WRITE_DELAY)
    }

    /** Forgets a block that is gone from the save, written already or still waiting. */
    async remove(name: string) {
        this.waiting.delete(name)
        await this.storage.removeItem(saveBlockCacheKey(name))
    }

    async flush() {
        if (this.timer) {
            clearTimeout(this.timer)
            this.timer = null
        }
        const blocks = [...this.waiting.values()]
        this.waiting.clear()
        for (const block of blocks) {
            try {
                await this.storage.setItem(saveBlockCacheKey(block.name), block)
            } catch (error) {
                // The save file itself is written separately.
                console.error('Could not cache a save block:', error)
            }
        }
    }
}

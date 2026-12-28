import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { SaveBlockCache, type CachedSaveBlock } from "./saveBlockCache"

const block = (name: string, byte: number): CachedSaveBlock => ({ type: 2, name, bytes: new Uint8Array([byte]), compression: false })

describe("SaveBlockCache", () => {
    let written: [string, number][]
    let cache: SaveBlockCache

    beforeEach(() => {
        vi.useFakeTimers()
        written = []
        cache = new SaveBlockCache({
            setItem: async (key, value) => {
                if (value.name === "broken") {
                    throw new Error("full")
                }
                written.push([key, value.bytes[0]])
            },
            removeItem: async (key) => {
                written = written.filter(([name]) => name !== key)
            },
        })
    })
    afterEach(async () => {
        await cache.flush()
        vi.useRealTimers()
    })

    it("writes only the newest version of each block", async () => {
        cache.put(block("a", 1))
        cache.put(block("b", 2))
        cache.put(block("a", 3))
        expect(written).toEqual([])
        await vi.advanceTimersByTimeAsync(30_000)
        expect(written).toEqual([["risuSaveBlock_a", 3], ["risuSaveBlock_b", 2]])
    })

    it("does not wait forever while blocks keep changing", async () => {
        for (let i = 0; i < 7; i++) {
            cache.put(block("a", i))
            await vi.advanceTimersByTimeAsync(5_000)
        }
        expect(written).toEqual([["risuSaveBlock_a", 5]])
    })

    it("writes the others when one fails", async () => {
        vi.spyOn(console, "error").mockImplementation(() => { })
        cache.put(block("broken", 1))
        cache.put(block("b", 2))
        await cache.flush()
        expect(written).toEqual([["risuSaveBlock_b", 2]])
    })

    it("writes at once when the page is hidden", async () => {
        const state = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")
        cache.put(block("a", 1))
        document.dispatchEvent(new Event("visibilitychange"))
        await vi.advanceTimersByTimeAsync(0)
        expect(written).toEqual([["risuSaveBlock_a", 1]])
        state.mockRestore()
    })

    it("forgets a removed block, written or waiting", async () => {
        cache.put(block("a", 1))
        await cache.flush()
        cache.put(block("a", 2))
        cache.put(block("b", 3))
        await cache.remove("a")
        await cache.flush()
        expect(written).toEqual([["risuSaveBlock_b", 3]])
    })
})

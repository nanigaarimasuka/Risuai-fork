/**
 * Sends only the changed bytes of a save to the node server.
 *
 * A save is a row of blocks (settings, presets, one per character, ...), and
 * a turn changes a few kilobytes in one of them. The server still has the last
 * save, so it can build the new one from its own file and those bytes.
 */

/** A part of the new file: bytes [from, to) of the stored file, or the next bytes sent. */
export type SavePatchPart = { copy: [from: number, to: number] } | { add: number }

export type SavePatch = {
    parts: SavePatchPart[]
    added: Uint8Array[]
    addedBytes: number
}

/** The blocks of a save in file order, after a header of headerBytes. */
export type SaveLayout = {
    headerBytes: number
    blocks: { name: string, bytes: Uint8Array }[]
}

/** How many bytes are equal from a[aAt] and b[bAt] on. */
function sameFrom(a: Uint8Array, aAt: number, b: Uint8Array, bAt: number, max: number): number {
    let n = 0
    while (n < max && a[aAt + n] === b[bAt + n]) n++
    return n
}

function sameEnd(a: Uint8Array, b: Uint8Array, max: number): number {
    let n = 0
    while (n < max && a[a.length - 1 - n] === b[b.length - 1 - n]) n++
    return n
}

/** Where equal text continues after a change is looked for this far ahead. */
const RESUME_WINDOW = 64 * 1024
const PROBE_BYTES = 32
/** Equal bytes that show a found place is the right one, not a repeated phrase. */
const SURE_BYTES = 1024
const MAX_CHANGES = 200

/**
 * After a difference at a[aAt] / b[bAt], finds where the two go on alike: a
 * few bytes of b, taken further and further ahead, are searched in a.
 */
function findResume(a: Uint8Array, aAt: number, aEnd: number, b: Uint8Array, bAt: number, bEnd: number): [number, number] | null {
    let best: [number, number] | null = null
    let bestLength = PROBE_BYTES
    const searchEnd = Math.min(aEnd, aAt + RESUME_WINDOW) - PROBE_BYTES
    for (let ahead = 0; ahead <= RESUME_WINDOW; ahead = Math.max(PROBE_BYTES, ahead * 2)) {
        const probe = bAt + ahead
        if (probe + PROBE_BYTES > bEnd) {
            break
        }
        for (let at = aAt; at <= searchEnd; at++) {
            if (a[at] !== b[probe] || sameFrom(a, at, b, probe, PROBE_BYTES) < PROBE_BYTES) {
                continue
            }
            const rest = Math.min(aEnd - at, bEnd - probe)
            const length = sameFrom(a, at, b, probe, Math.min(rest, SURE_BYTES))
            if (length === rest || length === SURE_BYTES) {
                return [at, probe]
            }
            if (length > bestLength) {
                best = [at, probe]
                bestLength = length
            }
            break
        }
    }
    return best
}

/** Calls copy for the parts of old found again in next, and add for the rest. */
function diffBlock(old: Uint8Array, next: Uint8Array, copy: (from: number, to: number) => void, add: (bytes: Uint8Array) => void) {
    const start = sameFrom(old, 0, next, 0, Math.min(old.length, next.length))
    const end = sameEnd(old, next, Math.min(old.length, next.length) - start)
    const oldEnd = old.length - end
    const nextEnd = next.length - end
    copy(0, start)
    let oldAt = start
    let nextAt = start
    for (let change = 0; change < MAX_CHANGES && nextAt < nextEnd && oldAt < oldEnd; change++) {
        const resume = findResume(old, oldAt, oldEnd, next, nextAt, nextEnd)
        if (!resume) {
            break
        }
        const [oldResume, nextResume] = resume
        const same = sameFrom(old, oldResume, next, nextResume, Math.min(oldEnd - oldResume, nextEnd - nextResume))
        add(next.subarray(nextAt, nextResume))
        copy(oldResume, oldResume + same)
        oldAt = oldResume + same
        nextAt = nextResume + same
    }
    add(next.subarray(nextAt, nextEnd))
    copy(oldEnd, old.length)
}

/**
 * Describes how to build the next save from the stored one. A block that was
 * not encoded again is the same array and is not compared; of a changed one,
 * the bytes that differ are sent.
 */
export function createSavePatch(stored: SaveLayout, next: SaveLayout): SavePatch {
    const storedBlocks = new Map<string, { bytes: Uint8Array, start: number }>()
    let position = stored.headerBytes
    for (const { name, bytes } of stored.blocks) {
        storedBlocks.set(name, { bytes, start: position })
        position += bytes.length
    }

    const patch: SavePatch = { parts: [], added: [], addedBytes: 0 }
    const copy = (from: number, to: number) => {
        if (from === to) return
        const last = patch.parts.at(-1)
        if (last && 'copy' in last && last.copy[1] === from) {
            last.copy[1] = to
            return
        }
        patch.parts.push({ copy: [from, to] })
    }
    const add = (bytes: Uint8Array) => {
        if (bytes.length === 0) return
        patch.parts.push({ add: bytes.length })
        patch.added.push(bytes)
        patch.addedBytes += bytes.length
    }

    copy(0, next.headerBytes)
    for (const { name, bytes } of next.blocks) {
        const old = storedBlocks.get(name)
        if (!old) {
            add(bytes)
            continue
        }
        const oldEnd = old.start + old.bytes.length
        if (old.bytes === bytes) {
            copy(old.start, oldEnd)
            continue
        }
        diffBlock(old.bytes, bytes, (from, to) => copy(old.start + from, old.start + to), add)
    }
    return patch
}

/** The request body: the length of the parts as JSON, that JSON, the added bytes. */
export function encodeSavePatch(patch: SavePatch): Uint8Array {
    const parts = new TextEncoder().encode(JSON.stringify(patch.parts))
    const body = new Uint8Array(4 + parts.length + patch.addedBytes)
    new DataView(body.buffer).setUint32(0, parts.length, true)
    body.set(parts, 4)
    let position = 4 + parts.length
    for (const bytes of patch.added) {
        body.set(bytes, position)
        position += bytes.length
    }
    return body
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))
    return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export interface PatchableStorage {
    setItem(key: string, value: Uint8Array): Promise<unknown>
    /** False when the server cannot apply it and needs the whole file. */
    patchItem(key: string, storedHash: string, nextHash: string, patch: Uint8Array): Promise<boolean>
}

/** Above this share of the file, sending all of it is as good and simpler. */
const MAX_PATCH_SHARE = 0.5

/**
 * Stores saves of one key, as a patch when the server has the previous one.
 * Both sides check the hashes of the old and the new file, so a save written
 * by something else in between, or an older server, gets the whole file.
 */
export class SavePatcher {
    private stored: { hash: string, layout: SaveLayout } | null = null

    constructor(private storage: PatchableStorage, private key: string) { }

    async save(data: Uint8Array, layout: SaveLayout): Promise<void> {
        const hash = await sha256Hex(data)
        const stored = this.stored
        // Unknown until this save is through.
        this.stored = null
        if (!stored || !await this.sendPatch(stored, hash, data, layout)) {
            await this.storage.setItem(this.key, data)
        }
        this.stored = { hash, layout }
    }

    private async sendPatch(stored: { hash: string, layout: SaveLayout }, hash: string, data: Uint8Array, layout: SaveLayout) {
        const patch = createSavePatch(stored.layout, layout)
        if (patch.addedBytes > data.length * MAX_PATCH_SHARE) {
            return false
        }
        return await this.storage.patchItem(this.key, stored.hash, hash, encodeSavePatch(patch))
    }
}

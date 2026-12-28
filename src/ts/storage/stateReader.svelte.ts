/**
 * A plain copy of a value that may be Svelte state, for writing it as JSON.
 *
 * Reading a property of a state object makes a signal for it, and a further
 * state object when its value is an object. JSON.stringify on the save did that
 * for every message of every chat, open or not, and none of it was ever freed.
 * A property's descriptor holds the same value and makes nothing.
 *
 * Strings are shared with the original. JSON.stringify gives the same text for
 * the copy as for the original.
 */
export function readState<T>(value: T): T {
    if (Array.isArray(value)) {
        const copy = new Array(value.length)
        for (let i = 0; i < copy.length; i++) {
            copy[i] = readState(Object.getOwnPropertyDescriptor(value, i)?.value)
        }
        return copy as T
    }
    if (value === null || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) {
        return value
    }
    const copy: Record<string, unknown> = {}
    // Reflect.ownKeys and not Object.keys, which asks for every descriptor too
    for (const key of Reflect.ownKeys(value)) {
        const descriptor = Object.getOwnPropertyDescriptor(value, key)
        if (typeof key !== 'string' || !descriptor?.enumerable) {
            continue
        }
        const read = readState('value' in descriptor ? descriptor.value : value[key as keyof T])
        if (key === '__proto__') {
            Object.defineProperty(copy, key, { value: read, enumerable: true, configurable: true, writable: true })
        }
        else {
            copy[key] = read
        }
    }
    return copy as T
}

// Builds a new save from the stored one and the changed bytes a client sent
// (see src/ts/storage/savePatch.ts for the format).
const crypto = require('crypto');
const fs = require('fs/promises');

function sha256Hex(bytes) {
    return crypto.createHash('sha256').update(bytes).digest('hex');
}

// Returns the new file, or null when the patch does not fit the stored file.
function applySavePatch(stored, body) {
    if (body.length < 4) return null;
    const partsLength = body.readUInt32LE(0);
    if (4 + partsLength > body.length) return null;
    let parts;
    try {
        parts = JSON.parse(body.toString('utf-8', 4, 4 + partsLength));
    } catch {
        return null;
    }
    if (!Array.isArray(parts)) return null;

    const pieces = [];
    let position = 4 + partsLength;
    for (const part of parts) {
        if (Array.isArray(part?.copy)) {
            const [from, to] = part.copy;
            if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from || to > stored.length) return null;
            pieces.push(stored.subarray(from, to));
        }
        else if (Number.isInteger(part?.add) && part.add >= 0 && position + part.add <= body.length) {
            pieces.push(body.subarray(position, position + part.add));
            position += part.add;
        }
        else {
            return null;
        }
    }
    return position === body.length ? Buffer.concat(pieces) : null;
}

// Replaces the file with its patched version. False, with the file untouched,
// when it is not the one the patch was made for or the result is not the one
// the client expects. The new file is written beside it and renamed, so a
// crash leaves the old one.
async function patchFile(filePath, storedHash, nextHash, body) {
    let stored;
    try {
        stored = await fs.readFile(filePath);
    } catch (error) {
        if (error?.code === 'ENOENT') return false;
        throw error;
    }
    if (sha256Hex(stored) !== storedHash) return false;
    const next = applySavePatch(stored, body);
    if (!next || sha256Hex(next) !== nextHash) return false;

    const temporaryPath = `${filePath}.${crypto.randomUUID()}.tmp`;
    try {
        await fs.writeFile(temporaryPath, next);
        await fs.rename(temporaryPath, filePath);
    } catch (error) {
        await fs.rm(temporaryPath, { force: true });
        throw error;
    }
    return true;
}

module.exports = { applySavePatch, patchFile };

// Sends a stored file so that a client that has it already gets a 304, and any
// other gets it as gzip when that makes it smaller.
const fs = require('fs/promises');
const { promisify } = require('util');
const { pipeline } = require('stream/promises');
const zlib = require('zlib');
const gzip = promisify(zlib.gzip);

const SAMPLE_BYTES = 64 * 1024;
const LEVEL = 3;

// The start of the file tells whether it is worth it: pictures and cold storage
// are compressed already, the database is not.
async function shrinks(handle, size) {
    if (size < 1024) return false;
    const sample = Buffer.alloc(Math.min(size, SAMPLE_BYTES));
    await handle.read(sample, 0, sample.length, 0);
    return (await gzip(sample, { level: LEVEL })).length < sample.length * 0.9;
}

async function sendSavedFile(req, res, filePath) {
    const handle = await fs.open(filePath);
    try {
        const { size, mtimeMs } = await handle.stat();
        res.setHeader('Content-Type', 'application/octet-stream');
        // Always ask first: another device may have saved.
        res.setHeader('Cache-Control', 'private, no-cache');
        res.setHeader('ETag', `W/"${size.toString(16)}-${mtimeMs.toString(16)}"`);
        res.vary('Accept-Encoding');
        if (req.fresh) {
            res.status(304).end();
            return;
        }
        if (size === 0) {
            res.end();
            return;
        }
        const packed = req.acceptsEncodings('gzip') === 'gzip' && await shrinks(handle, size);
        // Reads only the size known above, should the file grow meanwhile.
        const content = handle.createReadStream({ start: 0, end: size - 1, autoClose: false, highWaterMark: 256 * 1024 });
        if (packed) {
            res.setHeader('Content-Encoding', 'gzip');
            await pipeline(content, zlib.createGzip({ level: LEVEL }), res);
        } else {
            res.setHeader('Content-Length', size);
            await pipeline(content, res);
        }
    } finally {
        await handle.close();
    }
}

module.exports = { sendSavedFile };

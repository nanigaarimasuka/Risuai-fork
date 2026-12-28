// @vitest-environment node
import { afterAll, beforeAll, expect, test } from "vitest"
import express from "express"
import http from "node:http"
import { randomBytes } from "node:crypto"
import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { gunzipSync } from "node:zlib"
import { sendSavedFile } from "../../../server/node/sendSavedFile.cjs"

let dir: string
let server: http.Server

beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "risu-read-"))
    const app = express()
    app.get("/:name", (req, res, next) => sendSavedFile(req, res, path.join(dir, req.params.name)).catch(next))
    server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)) })
})

afterAll(async () => {
    server.close()
    await rm(dir, { recursive: true })
})

function get(name: string, headers: Record<string, string> = {}) {
    return new Promise<{ status: number, headers: http.IncomingHttpHeaders, body: Buffer }>((resolve, reject) => {
        const { port } = server.address() as { port: number }
        http.get({ port, path: "/" + name, headers }, res => {
            const chunks: Buffer[] = []
            res.on("data", chunk => chunks.push(chunk))
            res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks) }))
        }).on("error", reject)
    })
}

test("a file that shrinks is sent as gzip to a client that takes it", async () => {
    const data = Buffer.from("저장된 채팅 ".repeat(200_000))
    await writeFile(path.join(dir, "text"), data)
    const packed = await get("text", { "accept-encoding": "gzip, br" })
    expect(packed.headers["content-encoding"]).toBe("gzip")
    expect(packed.body.length).toBeLessThan(data.length / 10)
    expect(gunzipSync(packed.body).equals(data)).toBe(true)
    const plain = await get("text")
    expect(plain.headers["content-encoding"]).toBeUndefined()
    expect(plain.body.equals(data)).toBe(true)
})

test("a file that is compressed already is sent as it is", async () => {
    const data = randomBytes(300_000)
    await writeFile(path.join(dir, "packed"), data)
    const answer = await get("packed", { "accept-encoding": "gzip" })
    expect(answer.headers["content-encoding"]).toBeUndefined()
    expect(answer.body.equals(data)).toBe(true)
})

test("an unchanged file is not sent again, a changed one is", async () => {
    const file = path.join(dir, "again")
    await writeFile(file, "하나")
    const etag = String((await get("again")).headers.etag)
    const same = await get("again", { "if-none-match": etag })
    expect([same.status, same.body.length]).toEqual([304, 0])
    await writeFile(file, "두울")
    await utimes(file, new Date(), new Date(Date.now() + 5000))
    const changed = await get("again", { "if-none-match": etag })
    expect([changed.status, changed.body.toString()]).toEqual([200, "두울"])
})

test("an empty file gives an empty answer", async () => {
    await writeFile(path.join(dir, "empty"), "")
    const answer = await get("empty", { "accept-encoding": "gzip" })
    expect([answer.status, answer.body.length]).toEqual([200, 0])
})

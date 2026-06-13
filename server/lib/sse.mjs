/**
 * Server-Sent Events hub (PRD Section 06): one channel pushes job transitions
 * and entity changes to the client; chat streaming rides the same channel.
 * No websockets needed for a single user.
 */

export class SSEHub {
  constructor() {
    this.clients = new Set()
  }

  add(res) {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    })
    res.write(`event: hello\ndata: {"ok":true}\n\n`)
    this.clients.add(res)
    res.on("close", () => this.clients.delete(res))
  }

  /** Broadcast an event to all connected clients. */
  emit(event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
    for (const res of this.clients) {
      try {
        res.write(payload)
      } catch {
        this.clients.delete(res)
      }
    }
  }

  get size() {
    return this.clients.size
  }
}

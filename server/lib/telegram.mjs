/**
 * Telegram bot via long-polling (PRD F4 / P5). Bot token is configuration, not
 * a cloud dependency; there are no inbound ports. Capture from anywhere, morning
 * plan delivery, nudges.
 *
 * Gates cleanly when no token is configured (TELEGRAM_BOT_TOKEN unset): the
 * whole integration becomes a no-op so the app runs fine without it. In this
 * sandbox there is no token, so this path is exercised in the degraded form.
 */

const API = "https://api.telegram.org"

export class Telegram {
  constructor({ token = process.env.TELEGRAM_BOT_TOKEN, chatId = process.env.TELEGRAM_CHAT_ID, onMessage, fetchImpl = fetch } = {}) {
    this.token = token
    this.chatId = chatId
    this.onMessage = onMessage
    this.fetch = fetchImpl
    this.offset = 0
    this.polling = false
  }

  get enabled() {
    return Boolean(this.token)
  }

  async send(text) {
    if (!this.enabled || !this.chatId) return false
    try {
      await this.fetch(`${API}/bot${this.token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: this.chatId, text }),
      })
      return true
    } catch {
      return false
    }
  }

  async sendVoice(audioBuffer, caption = "") {
    if (!this.enabled || !this.chatId) return false
    // Real impl would multipart-upload the OGG; kept minimal for the sandbox.
    return this.send(caption || "(voice note)")
  }

  async _pollOnce() {
    const res = await this.fetch(
      `${API}/bot${this.token}/getUpdates?timeout=30&offset=${this.offset}`
    )
    const data = await res.json()
    if (!data.ok) return
    for (const u of data.result ?? []) {
      this.offset = u.update_id + 1
      const text = u.message?.text
      if (text && this.onMessage) {
        if (!this.chatId) this.chatId = u.message.chat.id
        await this.onMessage(text, u.message)
      }
    }
  }

  start() {
    if (!this.enabled || this.polling) return
    this.polling = true
    const loop = async () => {
      while (this.polling) {
        try {
          await this._pollOnce()
        } catch {
          await new Promise((r) => setTimeout(r, 5000))
        }
      }
    }
    loop()
  }

  stop() {
    this.polling = false
  }
}

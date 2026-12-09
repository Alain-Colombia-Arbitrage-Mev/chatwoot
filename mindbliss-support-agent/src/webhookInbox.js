import fs from 'node:fs';
import path from 'node:path';

export class WebhookInbox {
  constructor(config = {}) {
    this.directory = config.file || path.join(process.cwd(), 'data', 'webhook-inbox');
    this.running = false;
    this.sequence = 0;
  }

  append(payload, deliveryId) {
    fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    this.sequence += 1;
    const name = `${String(Date.now()).padStart(13, '0')}-${process.pid}-${String(this.sequence).padStart(6, '0')}.json`;
    const target = path.join(this.directory, name);
    const temp = `${target}.tmp`;
    const content = JSON.stringify({ payload, deliveryId, received_at: new Date().toISOString() });
    fs.writeFileSync(temp, content, { mode: 0o600 });
    fs.renameSync(temp, target);
    return name;
  }

  pending() {
    if (!fs.existsSync(this.directory)) return [];
    return fs.readdirSync(this.directory)
      .filter(name => name.endsWith('.json'))
      .sort()
      .map(name => {
        try {
          return { name, ...JSON.parse(fs.readFileSync(path.join(this.directory, name), 'utf8')) };
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  }

  async drain(handler) {
    if (this.running) return { processed: 0, failed: 0, skipped: true };
    this.running = true;
    let processed = 0;
    let failed = 0;
    try {
      for (const entry of this.pending()) {
        try {
          await handler(entry.payload, entry.deliveryId || '');
          fs.unlinkSync(path.join(this.directory, entry.name));
          processed += 1;
        } catch {
          failed += 1;
        }
      }
    } finally {
      this.running = false;
    }
    return { processed, failed };
  }
}

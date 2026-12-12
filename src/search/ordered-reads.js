'use strict';

// Prepare files concurrently, but execute the returned effects one at a time.
// Only the ordered consumer may publish diagnostics, matches or progress.
function orderedReads(prepare, maxBytes, stopped) {
  const width = Math.max(1, Math.min(4, Math.floor((16 * 1024 * 1024) / maxBytes)));
  const pending = [];
  async function consume() {
    const apply = await pending.shift();
    if (!stopped() && apply) await apply();
  }
  return {
    async push(file) {
      if (stopped()) return;
      // Observe failures immediately even if an earlier file is still reading.
      pending.push(prepare(file).catch(error => () => { throw error; }));
      if (pending.length >= width) await consume();
    },
    async drain() {
      while (pending.length) await consume();
    },
    async close() {
      await Promise.all(pending);
      pending.length = 0;
    }
  };
}

module.exports = { orderedReads };

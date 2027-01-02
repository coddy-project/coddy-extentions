import { MAX_BTW_MESSAGES } from "./core.js";

const LS_KEY = "ok-coddy:subchats:v1";

export function createChatStore() {
  let subchatIds = {};
  try {
    subchatIds = JSON.parse(globalThis.localStorage?.getItem(LS_KEY) || "{}") || {};
  } catch {
    subchatIds = {};
  }
  return {
    mode: "btw",
    btwThreads: new Map(),
    subchatMessages: new Map(),
    unsavedSubchats: new Map(),
    subchatIds,
    saveSubchatId(parentKey, sessionId) {
      if (sessionId) this.subchatIds[parentKey] = sessionId;
      else delete this.subchatIds[parentKey];
      try {
        globalThis.localStorage?.setItem(LS_KEY, JSON.stringify(this.subchatIds));
      } catch { /* приватный режим */ }
    },
    getBtwThread(key) {
      if (!this.btwThreads.has(key)) this.btwThreads.set(key, []);
      return this.btwThreads.get(key);
    },
    appendBtw(key, entry) {
      const thread = this.getBtwThread(key);
      thread.push(entry);
      if (thread.length > MAX_BTW_MESSAGES) thread.splice(0, thread.length - MAX_BTW_MESSAGES);
    },
    getSubchatThread(sessionId) {
      if (!this.subchatMessages.has(sessionId)) this.subchatMessages.set(sessionId, []);
      return this.subchatMessages.get(sessionId);
    },
  };
}

// chat-store.js — The assistant's conversation, kept in this browser's
// localStorage. It is the single source of truth: the chat window draws it and
// the model's memory is built from it, so what you see is what it remembers.
//
// Message: { id, role, text, at, ... }
//   role 'user'       failed: true if it never got an answer (not sent again)
//   role 'assistant'  persona: personality id, name: display name,
//                     actions: [{ cmd, state: 'pending'|'done'|'error', result }], cut: true
//   role 'divider'    the model's memory starts after the last one
//   role 'notice'     shown to the user only: { kind, forId }

const KEY = 'neotab-va-chat';
const MAX_STORED = 200;

let memory = null; // used only if localStorage is unavailable or full

export function loadMessages() {
  if (memory) return [...memory];
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter(m => m && m.id && m.role) : [];
  } catch {
    return [];
  }
}

function save(list) {
  const trimmed = list.slice(-MAX_STORED);
  try {
    localStorage.setItem(KEY, JSON.stringify(trimmed));
    memory = null;
  } catch {
    memory = trimmed;
  }
}

export function replaceMessages(list) { save(list); }

export function addMessage(message) {
  const full = { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, at: Date.now(), text: '', ...message };
  save([...loadMessages(), full]);
  return full;
}

export function updateMessage(id, patch) {
  const list = loadMessages();
  const index = list.findIndex(m => m.id === id);
  if (index === -1) return null;
  list[index] = { ...list[index], ...patch };
  save(list);
  return list[index];
}

export function removeMessage(id) {
  save(loadMessages().filter(m => m.id !== id));
}

// The part of the conversation the model can see: since the last divider,
// without notices or messages that never got an answer
export function currentConversation() {
  const list = loadMessages();
  const start = list.map(m => m.role).lastIndexOf('divider') + 1;
  return list.slice(start).filter(m => (m.role === 'user' || m.role === 'assistant') && !m.failed);
}

// Conversation as API messages, newest kept first within both limits
export function buildContext(maxMessages, maxChars) {
  const out = [];
  let chars = 0;
  for (const m of currentConversation().slice(-maxMessages).reverse()) {
    let content = m.text;
    for (const a of m.actions || []) content += `\nCMD: ${a.cmd}` + (a.result ? `\nResult: ${a.result}` : '');
    if (out.length && chars + content.length > maxChars) break;
    chars += content.length;
    out.unshift({ role: m.role, content });
  }
  return out;
}

export const CHAT_STORAGE_KEY = KEY;

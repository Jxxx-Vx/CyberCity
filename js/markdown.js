// markdown.js — Renders assistant replies (Markdown) as DOM nodes.
//
// Everything is built with createElement/textContent, never innerHTML, so
// whatever the model or a web page it quotes writes can't inject markup. Only
// http(s) links become clickable.

const FENCE = /^\s*(```+|~~~+)\s*([\w+#.-]*).*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*$/;
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>\s?/;
const ITEM = /^(\s*)([-*+•]|\d{1,3}[.)])\s+(.*)$/;
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

const el = (tag, className) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
};

export function renderMarkdown(text) {
  const fragment = document.createDocumentFragment();
  renderBlocks(fragment, String(text).replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n'));
  return fragment;
}

// ─── Blocks ─────────────────────────────────────────────────────────────────

function renderBlocks(parent, lines) {
  let paragraph = [];
  const flush = () => {
    if (!paragraph.length) return;
    const p = el('p');
    renderInline(p, paragraph.join('\n'));
    parent.appendChild(p);
    paragraph = [];
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) { flush(); i++; continue; }

    const fence = line.match(FENCE);
    if (fence) {
      flush();
      const indent = line.match(/^\s*/)[0].length;
      const code = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) {
        code.push(lines[i].slice(Math.min(indent, lines[i].match(/^\s*/)[0].length)));
        i++;
      }
      i++; // closing fence (or past the end if the reply was cut off)
      parent.appendChild(codeBlock(code.join('\n'), fence[2]));
      continue;
    }

    const heading = line.match(HEADING);
    if (heading) {
      flush();
      const h = el(`h${Math.min(heading[1].length + 2, 6)}`); // the page owns h1/h2
      renderInline(h, heading[2]);
      parent.appendChild(h);
      i++;
      continue;
    }

    if (RULE.test(line)) { flush(); parent.appendChild(el('hr')); i++; continue; }

    if (QUOTE.test(line)) {
      flush();
      const inner = [];
      while (i < lines.length && QUOTE.test(lines[i])) inner.push(lines[i++].replace(QUOTE, ''));
      const quote = el('blockquote');
      renderBlocks(quote, inner);
      parent.appendChild(quote);
      continue;
    }

    if (line.includes('|') && i + 1 < lines.length && lines[i + 1].includes('-') && TABLE_RULE.test(lines[i + 1])) {
      const header = tableCells(line);
      const aligns = tableCells(lines[i + 1]);
      if (header.length === aligns.length) {
        flush();
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) rows.push(tableCells(lines[i++]));
        parent.appendChild(tableBlock(header, aligns, rows));
        continue;
      }
    }

    const item = line.match(ITEM);
    // "120. They won" in the middle of a paragraph is a sentence, not a list:
    // only a list starting at 1 may follow text directly
    if (item && !(paragraph.length && /^\d/.test(item[2]) && parseInt(item[2], 10) !== 1)) {
      flush();
      i = renderList(parent, lines, i);
      continue;
    }

    paragraph.push(line.trim());
    i++;
  }
  flush();
}

function renderList(parent, lines, start) {
  const first = lines[start].match(ITEM);
  const baseIndent = first[1].length;
  const ordered = /^\d/.test(first[2]);
  const list = el(ordered ? 'ol' : 'ul');
  if (ordered) {
    const n = parseInt(first[2], 10);
    if (n !== 1) list.start = n;
  }

  let i = start;
  while (i < lines.length) {
    const m = lines[i].match(ITEM);
    if (!m || /^\d/.test(m[2]) !== ordered || m[1].length < baseIndent || m[1].length > baseIndent + 1) break;

    // Everything indented under the marker belongs to this item
    const content = [m[3]];
    i++;
    while (i < lines.length) {
      const next = lines[i];
      const indent = next.match(/^\s*/)[0].length;
      if (!next.trim()) {
        // A blank line only continues the item if indented content follows it
        let j = i + 1;
        while (j < lines.length && !lines[j].trim()) j++;
        if (j < lines.length && lines[j].match(/^\s*/)[0].length > baseIndent + 1) { content.push(''); i++; continue; }
        break;
      }
      if (indent > baseIndent + 1) { content.push(next.slice(Math.min(indent, baseIndent + m[2].length + 1))); i++; continue; }
      if (ITEM.test(next) || FENCE.test(next) || HEADING.test(next) || RULE.test(next) || QUOTE.test(next)) break;
      content.push(next.trim()); // wrapped text
      i++;
    }

    const li = el('li');
    const task = content[0].match(/^\[([ xX])\]\s+(.*)$/);
    if (task) {
      content[0] = task[2];
      li.className = task[1] === ' ' ? 'task' : 'task done';
    }
    renderBlocks(li, content);
    // Keep simple items tight: unwrap the leading paragraph
    if (li.firstElementChild?.tagName === 'P') li.firstElementChild.replaceWith(...li.firstElementChild.childNodes);
    list.appendChild(li);

    // Items may be separated by blank lines
    let j = i;
    while (j < lines.length && !lines[j].trim()) j++;
    const after = j < lines.length && lines[j].match(ITEM);
    if (after && /^\d/.test(after[2]) === ordered) i = j;
  }
  parent.appendChild(list);
  return i;
}

function codeBlock(code, language) {
  const wrap = el('div', 'md-code');
  const bar = el('div', 'md-code-bar');
  const name = el('span');
  name.textContent = language || 'code';
  const copy = el('button', 'md-code-copy');
  copy.type = 'button';
  copy.textContent = 'Copy';
  bar.append(name, copy);
  const pre = el('pre');
  const body = el('code');
  body.textContent = code;
  pre.appendChild(body);
  wrap.append(bar, pre);
  return wrap;
}

function tableCells(line) {
  return line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|'));
}

function tableBlock(header, aligns, rows) {
  const wrap = el('div', 'md-table');
  const table = el('table');
  const align = aligns.map(a => a.endsWith(':') ? (a.startsWith(':') ? 'center' : 'right') : '');
  const addRow = (section, cells, tag) => {
    const tr = el('tr');
    header.forEach((_, c) => {
      const cell = el(tag);
      if (align[c]) cell.style.textAlign = align[c];
      renderInline(cell, cells[c] || '');
      tr.appendChild(cell);
    });
    section.appendChild(tr);
  };
  const thead = el('thead');
  const tbody = el('tbody');
  addRow(thead, header, 'th');
  rows.forEach(r => addRow(tbody, r, 'td'));
  table.append(thead, tbody);
  wrap.appendChild(table);
  return wrap;
}

// ─── Inline ─────────────────────────────────────────────────────────────────

const URL_BODY = String.raw`https?:\/\/(?:[^\s()<>]|\([^\s()<>]*\))+`;
const INLINE = {
  escape: /\\([\\`*_{}[\]()#+\-.!|~>])/y,
  code: /(`+)(?!`)([\s\S]*?[^`])\1(?!`)/y,
  link: new RegExp(String.raw`!?\[((?:[^\[\]]|\[[^\]]*\])*)\]\(\s*<?(${URL_BODY})>?(?:\s+"[^"]*")?\s*\)`, 'y'),
  bare: new RegExp(String.raw`<?(${URL_BODY}|www\.[^\s()<>]+\.[^\s()<>]+)>?`, 'y'),
  strong: /(\*\*|__)(?=\S)([\s\S]*?\S)\1/y,
  strike: /~~(?=\S)([\s\S]*?\S)~~/y,
  em: /([*_])(?=[^\s*_])([\s\S]*?[^\s*_])\1(?![\w*])/y,
  br: /<br\s*\/?>|\n/iy,
};
const at = (re, text, i) => { re.lastIndex = i; return re.exec(text); };

function renderInline(parent, text) {
  let plain = '';
  const flush = () => { if (plain) parent.appendChild(document.createTextNode(plain)); plain = ''; };
  const push = (node) => { flush(); parent.appendChild(node); };

  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const afterWord = i > 0 && /[\w]/.test(text[i - 1]);
    let m = null;

    if (ch === '\\' && (m = at(INLINE.escape, text, i))) {
      plain += m[1];
    } else if (ch === '`' && (m = at(INLINE.code, text, i))) {
      const code = el('code');
      code.textContent = m[2].trim();
      push(code);
    } else if ((ch === '[' || ch === '!') && (m = at(INLINE.link, text, i))) {
      push(linkNode(m[2], m[1] || hostLabel(m[2])));
    } else if ((ch === 'h' || ch === 'w' || ch === '<') && !afterWord && (m = at(INLINE.bare, text, i))) {
      // Sentence punctuation after a URL isn't part of it
      const url = m[1].replace(/[.,!?;:'"*_]+$/, '');
      push(linkNode(url, hostLabel(url)));
      if (!m[0].startsWith('<')) m[0] = url;
    } else if ((ch === '*' || (ch === '_' && !afterWord)) && (m = at(INLINE.strong, text, i))) {
      const strong = el('strong');
      renderInline(strong, m[2]);
      push(strong);
    } else if (ch === '~' && (m = at(INLINE.strike, text, i))) {
      const del = el('del');
      renderInline(del, m[1]);
      push(del);
    } else if ((ch === '*' || ch === '_') && !afterWord && (m = at(INLINE.em, text, i))) {
      const em = el('em');
      renderInline(em, m[2]);
      push(em);
    } else if ((ch === '\n' || ch === '<') && (m = at(INLINE.br, text, i))) {
      push(el('br'));
    }

    if (m) i += m[0].length;
    else { plain += ch; i++; }
  }
  flush();
}

function hostLabel(url) {
  try { return new URL(url.startsWith('www.') ? `https://${url}` : url).hostname.replace(/^www\./, ''); }
  catch { return url; }
}

function linkNode(url, label) {
  const a = el('a');
  a.href = url.startsWith('www.') ? `https://${url}` : url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.title = url;
  if (/^https?:\/\//.test(label)) label = hostLabel(label);
  renderInlineLabel(a, label);
  return a;
}

// Link text may be bold/code, but never contain another link
function renderInlineLabel(a, label) {
  a.textContent = label.replace(/\*\*|__|`/g, '');
}

// ─── Speech ─────────────────────────────────────────────────────────────────

// The same reply as plain sentences for text-to-speech
export function markdownToSpeech(text) {
  return String(text)
    .replace(/```[\s\S]*?(```|$)/g, '\nI put the code in the chat.\n')
    .split('\n')
    .filter(line => !TABLE_RULE.test(line) || !line.includes('-'))
    .map(line => {
      let s = line.trim()
        .replace(/^#{1,6}\s+/, '')
        .replace(/^>\s?/, '')
        .replace(/^(?:[-*+•]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?/, '');
      if (/^\|.*\|$/.test(s)) s = tableCells(s).filter(Boolean).join(', ');
      s = s
        .replace(/!?\[([^\]]+)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
        .replace(/https?:\/\/(?:www\.)?([^\s/)]+)\S*/g, '$1')
        .replace(/(\*\*|__|~~|`)/g, '')
        .replace(/(^|[^\w*])[*_](\S(?:.*?\S)?)[*_](?!\w)/g, '$1$2')
        .trim();
      return s && !/[.!?:;,…]["')]?$/.test(s) ? `${s}.` : s;
    })
    .filter(Boolean)
    .join(' ');
}

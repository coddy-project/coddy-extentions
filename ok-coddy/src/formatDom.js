export function el(doc, tag, className = "", text = "") {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

export function button(doc, className, text, onClick, title = "") {
  const b = el(doc, "button", className, text);
  b.type = "button";
  if (title) b.title = title;
  if (onClick) b.addEventListener("click", onClick);
  return b;
}

function appendInline(parent, text, doc) {
  const re = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
  let last = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parent.append(doc.createTextNode(text.slice(last, m.index)));
    const token = m[0];
    if (token.startsWith("`")) parent.append(el(doc, "code", "", token.slice(1, -1)));
    else parent.append(el(doc, "strong", "", token.slice(2, -2)));
    last = m.index + token.length;
  }
  if (last < text.length) parent.append(doc.createTextNode(text.slice(last)));
}

/** Безопасный Markdown-lite: только текстовые узлы и ограниченные теги, без innerHTML. */
export function appendRichText(container, markdown, doc = container.ownerDocument) {
  const src = String(markdown ?? "");
  const blocks = src.split(/```([\w+-]*)\n?([\s\S]*?)```/g);
  for (let i = 0; i < blocks.length; i += 3) {
    const prose = blocks[i];
    if (prose && prose.trim()) {
      for (const para of prose.split(/\n{2,}/)) {
        if (!para.trim()) continue;
        const p = el(doc, "p");
        appendInline(p, para.replace(/^\s*[-•]\s+/gm, "• "), doc);
        container.append(p);
      }
    }
    const code = blocks[i + 2];
    if (code !== undefined && code !== "") {
      const pre = el(doc, "pre");
      const c = el(doc, "code", "", code.replace(/\n$/, ""));
      pre.append(c);
      container.append(pre);
    }
  }
}

export async function copyToClipboard(text) {
  if (globalThis.navigator?.clipboard?.writeText) {
    await globalThis.navigator.clipboard.writeText(text);
    return true;
  }
  return false;
}

import { Marked } from "marked";
import DOMPurify from "dompurify";

function literal({ text }) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

// Do not hand embedded HTML or image requests to the browser, even during parsing.
const markdown = new Marked({
  gfm: true,
  renderer: {
    html: literal,
    image: literal,
  },
});

export function renderPreview(element, source) {
  const content = DOMPurify.sanitize(markdown.parse(source), {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: [
      "p",
      "br",
      "hr",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "strong",
      "em",
      "del",
      "code",
      "pre",
      "blockquote",
      "ul",
      "ol",
      "li",
      "input",
      "table",
      "thead",
      "tbody",
      "th",
      "tr",
      "td",
      "a",
    ],
    ALLOWED_ATTR: ["href", "start", "checked", "disabled", "type", "align"],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  });
  for (const link of content.querySelectorAll("a")) {
    if (!/^https?:\/\//i.test(link.getAttribute("href") || "")) {
      link.replaceWith(...link.childNodes);
      continue;
    }
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }
  for (const check of content.querySelectorAll("input")) {
    check.type = "checkbox";
    check.disabled = true;
    check.closest("li")?.classList.add("nt-task");
  }
  element.replaceChildren(content);
}

const REMOVE_TAGS = new Set([
  "SCRIPT", "IFRAME", "OBJECT", "EMBED", "FORM",
  "INPUT", "BUTTON", "TEXTAREA", "SELECT", "APPLET",
  "LINK", "META",
]);

/**
 * Sanitize HTML email content for safe rendering in a sandboxed iframe.
 * Returns { html, hasExternalImages }.
 */
export function sanitizeHtml(
  html: string,
  options: { allowExternalImages: boolean }
): { html: string; hasExternalImages: boolean } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");
  let hasExternalImages = false;

  // Remove dangerous elements
  for (const tag of REMOVE_TAGS) {
    const els = doc.querySelectorAll(tag);
    els.forEach((el) => el.remove());
  }

  // Walk all elements
  const all = doc.querySelectorAll("*");
  for (const el of all) {
    // Remove event handlers
    const attrs = Array.from(el.attributes);
    for (const attr of attrs) {
      if (attr.name.startsWith("on")) {
        el.removeAttribute(attr.name);
      }
      // Remove javascript: URLs
      if (
        (attr.name === "href" || attr.name === "src" || attr.name === "action") &&
        attr.value.trim().toLowerCase().startsWith("javascript:")
      ) {
        el.removeAttribute(attr.name);
      }
    }

    // Move href to data-href so links don't navigate inside the iframe
    if (el.tagName === "A") {
      const href = el.getAttribute("href");
      if (href) {
        el.setAttribute("data-href", href);
        el.removeAttribute("href");
        (el as HTMLElement).style.cursor = "pointer";
      }
    }

    // Handle images
    if (el.tagName === "IMG") {
      const src = el.getAttribute("src") ?? "";
      if (src.startsWith("http://") || src.startsWith("https://")) {
        hasExternalImages = true;
        if (!options.allowExternalImages) {
          el.removeAttribute("src");
          el.setAttribute("data-blocked-src", src);
          el.setAttribute("alt", "[image]");
        }
      }
    }

    // Block external CSS background images
    const style = el.getAttribute("style");
    if (style && /url\s*\(\s*['"]?https?:/.test(style)) {
      hasExternalImages = true;
      if (!options.allowExternalImages) {
        el.setAttribute(
          "style",
          style.replace(/url\s*\([^)]*https?:[^)]*\)/gi, "none")
        );
      }
    }
  }

  return { html: doc.body.innerHTML, hasExternalImages };
}

import { createSignal, createEffect, on, onCleanup } from "solid-js";
import { openUrl } from "@tauri-apps/plugin-opener";
import { sanitizeHtml } from "../lib/sanitizeHtml";
import { resolveCidImages } from "../lib/resolveCidImages";
import { loadExternalImages } from "../stores/settingsStore";
import type { Attachment } from "../types";

interface HtmlMessageBodyProps {
  html: string;
  envelopeId: number;
  attachments: Attachment[];
}

const BASE_STYLE = `
  * { margin: 0; padding: 0; }
  :host {
    display: block;
    background: #ffffff;
    border-radius: 4px;
    max-width: 680px;
    overflow: hidden;
  }
  .email-root {
    padding: 12px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: 14px;
    line-height: 1.5;
    color: #1a1a1a;
    word-wrap: break-word;
    overflow-wrap: break-word;
  }
  img { max-width: 100%; height: auto; }
  a[data-href] { color: #2563eb; cursor: pointer; }
  pre { white-space: pre-wrap; }
  table { max-width: 100%; }
  blockquote {
    margin: 8px 0;
    padding-left: 12px;
    border-left: 3px solid #d1d5db;
    color: #6b7280;
  }
`;

export default function HtmlMessageBody(props: HtmlMessageBodyProps) {
  const [hasExtImages, setHasExtImages] = createSignal(false);
  const [userAllowed, setUserAllowed] = createSignal(false);
  let hostRef: HTMLDivElement | undefined;
  let shadow: ShadowRoot | undefined;

  const allowExternal = () => loadExternalImages() || userAllowed();

  function handleClick(e: MouseEvent) {
    const target = (e.target as Element).closest("a[data-href]");
    if (target) {
      e.preventDefault();
      e.stopPropagation();
      const href = target.getAttribute("data-href");
      if (href && (href.startsWith("http://") || href.startsWith("https://"))) {
        openUrl(href);
      }
    }
  }

  createEffect(
    on(
      () => [props.html, props.envelopeId, allowExternal()] as const,
      async ([html, envelopeId, allow]) => {
        if (!hostRef) return;

        // Create shadow root on first render
        if (!shadow) {
          shadow = hostRef.attachShadow({ mode: "open" });
          shadow.addEventListener("click", handleClick);
        }

        // Sanitize
        const { html: sanitized, hasExternalImages } = sanitizeHtml(html, {
          allowExternalImages: allow,
        });
        setHasExtImages(hasExternalImages);

        // Resolve CID images
        const resolved = await resolveCidImages(sanitized, envelopeId);

        // Render into shadow DOM
        shadow.innerHTML = `<style>${BASE_STYLE}</style><div class="email-root">${resolved}</div>`;
      }
    )
  );

  onCleanup(() => {
    if (shadow) {
      shadow.removeEventListener("click", handleClick);
    }
  });

  return (
    <div class="html-message-body">
      {hasExtImages() && !allowExternal() && (
        <div class="external-images-banner">
          <span>External images are blocked.</span>
          <button class="load-images-btn" onClick={() => setUserAllowed(true)}>
            Load images
          </button>
        </div>
      )}
      <div ref={hostRef} class="html-message-shadow-host" />
    </div>
  );
}

import { For, Show, onMount } from "solid-js";
import { mailState, loadMessageBody } from "../stores/mailStore";
import type { Message } from "../types";

const COLORS = [
  "#53a8b6", "#e8a87c", "#d67ab1", "#85dcb8",
  "#c9b1ff", "#f6c971", "#ff8c94", "#89cff0",
];

function participantColor(email: string): string {
  let hash = 0;
  for (let i = 0; i < email.length; i++) {
    hash = ((hash << 5) - hash) + email.charCodeAt(i);
    hash |= 0;
  }
  return COLORS[Math.abs(hash) % COLORS.length];
}

function initial(msg: Message): string {
  const name = msg.envelope.from?.name;
  if (name) return name.charAt(0).toUpperCase();
  const addr = msg.envelope.from?.addr ?? "?";
  return addr.charAt(0).toUpperCase();
}

export default function ThreadView() {
  let selectedRef: HTMLDivElement | undefined;

  onMount(() => {
    // Auto-scroll to selected message after render
    if (selectedRef) {
      requestAnimationFrame(() => selectedRef!.scrollIntoView({ block: "nearest" }));
    }
  });

  const subject = () => {
    const first = mailState.threadMessages[0];
    if (!first) return "";
    // Strip Re:/Fwd: prefixes to show the base subject
    return (first.envelope.subject ?? "(no subject)").replace(/^(Re|Fwd):\s*/i, "");
  };

  return (
    <div class="thread-view">
      <div class="thread-subject">{subject()}</div>
      <For each={mailState.threadMessages}>
        {(msg) => {
          const isSelected = () => msg.envelope.id === mailState.selectedEnvelopeId;
          const color = () => participantColor(msg.envelope.from?.addr ?? "");
          const fromName = () => msg.envelope.from?.name ?? msg.envelope.from?.addr ?? "Unknown";

          return (
            <div
              class={`thread-message ${isSelected() ? "selected" : ""}`}
              ref={(el) => { if (isSelected()) selectedRef = el; }}
            >
              <div class="thread-message-header">
                <div
                  class="thread-message-avatar"
                  style={{ background: color() }}
                >
                  {initial(msg)}
                </div>
                <div class="thread-message-meta">
                  <div class="thread-message-from" style={{ color: color() }}>
                    {fromName()}
                  </div>
                  <div class="thread-message-date">
                    {new Date(msg.envelope.date).toLocaleString()}
                  </div>
                </div>
              </div>
              <div class="thread-message-body">
                <Show when={msg.text_body} fallback={
                  <div
                    class="thread-message-load"
                    onClick={() => loadMessageBody(msg.envelope.id)}
                  >
                    Load message...
                  </div>
                }>
                  <pre class="message-text">{msg.text_body}</pre>
                </Show>
              </div>
            </div>
          );
        }}
      </For>
    </div>
  );
}

import { For, Show, createEffect } from "solid-js";
import { mailState, toggleThreadExpand, setThreadFocus } from "../stores/mailStore";
import type { Message } from "../types";

function initial(msg: Message): string {
  const name = msg.envelope.from?.name;
  if (name) return name.charAt(0).toUpperCase();
  const addr = msg.envelope.from?.addr ?? "?";
  return addr.charAt(0).toUpperCase();
}

export default function ThreadView() {
  let containerRef: HTMLDivElement | undefined;

  // Auto-scroll to focused message when focus changes
  createEffect(() => {
    const idx = mailState.focusedThreadIndex;
    if (idx < 0 || !containerRef) return;
    const el = containerRef.querySelector(`[data-thread-idx="${idx}"]`);
    if (el) el.scrollIntoView({ block: "nearest" });
  });

  const subject = () => {
    const first = mailState.threadMessages[0];
    if (!first) return "";
    return (first.envelope.subject ?? "(no subject)").replace(/^(Re|Fwd):\s*/i, "");
  };

  return (
    <div class="thread-view" ref={containerRef}>
      <div class="thread-subject">{subject()}</div>
      <For each={mailState.threadMessages}>
        {(msg, i) => {
          const isFocused = () => i() === mailState.focusedThreadIndex;
          const isExpanded = () => mailState.expandedThreadIds.has(msg.envelope.id);
          const fromName = () => msg.envelope.from?.name ?? msg.envelope.from?.addr ?? "Unknown";

          return (
            <div
              class={`thread-message ${isFocused() ? "focused" : ""} ${isExpanded() ? "expanded" : "collapsed"}`}
              data-thread-idx={i()}
              onClick={() => {
                setThreadFocus(i());
                toggleThreadExpand();
              }}
            >
              <div class="thread-message-header">
                <div class="thread-message-avatar">
                  {initial(msg)}
                </div>
                <div class="thread-message-from">
                  {fromName()}
                </div>
                <Show when={!isExpanded()}>
                  <div class="thread-message-preview">
                    {msg.envelope.preview ?? ""}
                  </div>
                </Show>
                <div class="thread-message-date">
                  {new Date(msg.envelope.date).toLocaleString()}
                </div>
              </div>
              <Show when={isExpanded()}>
                <div class="thread-message-body">
                  <Show when={msg.text_body} fallback={
                    <div class="thread-message-loading">Loading...</div>
                  }>
                    <pre class="message-text">{msg.text_body}</pre>
                  </Show>
                </div>
              </Show>
            </div>
          );
        }}
      </For>
    </div>
  );
}

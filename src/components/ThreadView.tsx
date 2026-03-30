import { For, Show, createEffect, createSignal } from "solid-js";
import { mailState, toggleThreadExpand, setThreadFocus } from "../stores/mailStore";
import { composeState } from "../stores/composeStore";
import { textOnlyMode } from "../stores/settingsStore";
import { splitQuoted } from "../lib/splitQuoted";
import ComposeForm from "./ComposeForm";
import HtmlMessageBody from "./HtmlMessageBody";
import Timestamp from "./Timestamp";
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
                  <Timestamp date={msg.envelope.date} />
                </div>
              </div>
              <Show when={isExpanded()}>
                <div class="thread-message-body" onClick={(e) => e.stopPropagation()}>
                  <Show when={msg.text_body || msg.html_body} fallback={
                    <div class="thread-message-loading">Loading...</div>
                  }>
                    <MessageBody message={msg} />
                  </Show>
                </div>
              </Show>
            </div>
          );
        }}
      </For>
      <Show when={composeState.isComposing && (composeState.mode === "reply" || composeState.mode === "reply-all")}>
        <ComposeForm inline />
      </Show>
    </div>
  );
}

function MessageBody(props: { message: Message }) {
  const [showQuoted, setShowQuoted] = createSignal(false);
  const useHtml = () => !textOnlyMode() && !!props.message.html_body;
  const split = () => splitQuoted(props.message.text_body ?? "");

  return (
    <Show when={useHtml()} fallback={
      <>
        <pre class="message-text">{split().original}</pre>
        <Show when={split().quoted}>
          <Show when={!showQuoted()}>
            <button
              class="quoted-toggle"
              onClick={() => setShowQuoted(true)}
            >
              ...
            </button>
          </Show>
          <Show when={showQuoted()}>
            <button
              class="quoted-toggle"
              onClick={() => setShowQuoted(false)}
            >
              Hide quoted text
            </button>
            <pre class="message-text quoted-text">{split().quoted}</pre>
          </Show>
        </Show>
      </>
    }>
      <HtmlMessageBody
        html={props.message.html_body!}
        envelopeId={props.message.envelope.id}
        attachments={props.message.attachments}
      />
    </Show>
  );
}

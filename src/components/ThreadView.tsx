import { For, Show, createEffect, createSignal } from "solid-js";
import { mailState, toggleThreadExpand, setThreadFocus } from "../stores/mailStore";
import { composeState, addRecipient, removeRecipient, updateField, sendCompose, cancelCompose } from "../stores/composeStore";
import { splitQuoted } from "../lib/splitQuoted";
import AddressInput from "./AddressInput";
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
                  <Show when={msg.text_body} fallback={
                    <div class="thread-message-loading">Loading...</div>
                  }>
                    <MessageBody text={msg.text_body!} />
                  </Show>
                </div>
              </Show>
            </div>
          );
        }}
      </For>
      <Show when={composeState.isComposing && (composeState.mode === "reply" || composeState.mode === "reply-all")}>
        <InlineReply />
      </Show>
    </div>
  );
}

function InlineReply() {
  const [editableText, setEditableText] = createSignal(composeState.body);
  const [showFields, setShowFields] = createSignal(false);
  const canSend = () => composeState.to.length > 0 && !composeState.isSending;

  function handleInput(value: string) {
    setEditableText(value);
    updateField("body", value);
  }

  let textareaRef: HTMLTextAreaElement | undefined;

  createEffect(() => {
    if (composeState.isComposing && textareaRef) {
      requestAnimationFrame(() => {
        textareaRef!.focus();
        textareaRef!.scrollIntoView({ block: "nearest" });
      });
    }
  });

  const toSummary = () => composeState.to.map((a) => a.name ?? a.addr).join(", ");

  return (
    <div class="thread-message expanded">
      <div class="thread-message-header">
        <div class="thread-message-avatar">
          <span style={{ "font-size": "14px" }}>+</span>
        </div>
        <div class="thread-message-from">
          <span
            class={showFields() ? "inline-reply-label" : "inline-reply-to-summary"}
            onClick={() => setShowFields((v) => !v)}
          >
            To: {toSummary()}
          </span>
        </div>
        <Show when={!showFields()}>
          <span class="inline-reply-cc-link" onClick={() => setShowFields(true)}>
            Cc Bcc
          </span>
        </Show>
      </div>

      <Show when={showFields()}>
        <div class="inline-reply-fields" onClick={(e) => e.stopPropagation()}>
          <AddressInput
            label="To"
            addresses={composeState.to}
            onAdd={(a) => addRecipient("to", a)}
            onRemove={(i) => removeRecipient("to", i)}
          />
          <AddressInput
            label="Cc"
            addresses={composeState.cc}
            onAdd={(a) => addRecipient("cc", a)}
            onRemove={(i) => removeRecipient("cc", i)}
          />
          <AddressInput
            label="Bcc"
            addresses={composeState.bcc}
            onAdd={(a) => addRecipient("bcc", a)}
            onRemove={(i) => removeRecipient("bcc", i)}
          />
        </div>
      </Show>

      <div class="thread-message-body" onClick={(e) => e.stopPropagation()}>
        <textarea
          ref={textareaRef}
          class="compose-textarea thread-reply-textarea"
          value={editableText()}
          onInput={(e) => handleInput(e.currentTarget.value)}
          onKeyDown={(e) => e.stopPropagation()}
          placeholder="Write your reply..."
        />
      </div>

      <div class="compose-footer">
        <button
          class="btn btn-primary"
          onClick={sendCompose}
          disabled={!canSend()}
        >
          {composeState.isSending ? "Sending..." : "Send"}
        </button>
        <button class="btn btn-secondary" onClick={cancelCompose}>
          Discard
        </button>
      </div>
    </div>
  );
}

function MessageBody(props: { text: string }) {
  const [showQuoted, setShowQuoted] = createSignal(false);
  const split = () => splitQuoted(props.text);

  return (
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
  );
}

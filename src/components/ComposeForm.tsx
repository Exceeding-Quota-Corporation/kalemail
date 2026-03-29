import { createSignal, createEffect, Show } from "solid-js";
import {
  composeState,
  addRecipient,
  removeRecipient,
  updateField,
  sendCompose,
  cancelCompose,
} from "../stores/composeStore";
import { setThreadFocus } from "../stores/mailStore";
import { splitQuoted } from "../lib/splitQuoted";
import AddressInput from "./AddressInput";

interface ComposeFormProps {
  inline?: boolean;
}

export default function ComposeForm(props: ComposeFormProps) {
  const inline = props.inline ?? false;
  const isReply = composeState.mode === "reply" || composeState.mode === "reply-all";

  const [showFields, setShowFields] = createSignal(
    inline ? false : (composeState.cc.length > 0 || composeState.bcc.length > 0)
  );
  const [showQuoted, setShowQuoted] = createSignal(false);

  // For standalone mode, split body into editable + quoted parts
  const initialSplit = inline ? null : splitQuoted(composeState.body);
  const [editableText, setEditableText] = createSignal(
    inline ? composeState.body : (initialSplit?.original ?? "")
  );
  const quotedText = initialSplit?.quoted ?? null;

  function autoResize(el: HTMLTextAreaElement) {
    el.style.height = "auto";
    el.style.height = el.scrollHeight + "px";
  }

  function handleBodyInput(value: string, el?: HTMLTextAreaElement) {
    setEditableText(value);
    if (inline) {
      updateField("body", value);
    } else {
      const full = quotedText ? value + "\n\n" + quotedText : value;
      updateField("body", full);
    }
    if (inline && el) autoResize(el);
  }

  let textareaRef: HTMLTextAreaElement | undefined;

  createEffect(() => {
    if (composeState.isComposing && textareaRef) {
      const focusBody = inline || isReply;
      if (focusBody) {
        requestAnimationFrame(() => {
          textareaRef!.focus();
          if (inline) textareaRef!.scrollIntoView({ block: "nearest" });
          else textareaRef!.setSelectionRange(0, 0);
        });
      }
    }
  });

  const canSend = () => composeState.to.length > 0 && !composeState.isSending;
  const toSummary = () => composeState.to.map((a) => a.name ?? a.addr).join(", ");

  // --- Inline mode (reply in thread) ---
  if (inline) {
    return (
      <div class="thread-message expanded compose">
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
            onInput={(e) => handleBodyInput(e.currentTarget.value, e.currentTarget)}
            onFocus={() => setThreadFocus(-1)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="Write your reply..."
          />
        </div>

        <div class="compose-footer">
          <button class="btn btn-primary" onClick={sendCompose} disabled={!canSend()}>
            {composeState.isSending ? "Sending..." : "Send"}
          </button>
          <button class="btn btn-secondary" onClick={cancelCompose}>
            Discard
          </button>
        </div>
      </div>
    );
  }

  // --- Standalone mode (new message / forward) ---
  return (
    <div class="compose-form">
      <div class="compose-fields">
        <div class="address-row-wrap">
          <AddressInput
            label="To"
            addresses={composeState.to}
            onAdd={(a) => addRecipient("to", a)}
            onRemove={(i) => removeRecipient("to", i)}
            autofocus={!isReply}
          />
          <Show when={!showFields()}>
            <button class="compose-toggle" onClick={() => setShowFields(true)}>
              Cc Bcc
            </button>
          </Show>
        </div>

        <Show when={showFields()}>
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
        </Show>

        <div class="compose-subject-row">
          <label class="address-label">Subject</label>
          <input
            class="compose-subject-input"
            type="text"
            value={composeState.subject}
            onInput={(e) => updateField("subject", e.currentTarget.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="Type a subject..."
          />
        </div>
      </div>

      <div class="compose-body">
        <textarea
          ref={textareaRef}
          class="compose-textarea"
          value={editableText()}
          onInput={(e) => handleBodyInput(e.currentTarget.value)}
          onKeyDown={(e) => e.stopPropagation()}
          placeholder="Write your message..."
        />
        <Show when={quotedText}>
          <div class="compose-quoted-section">
            <Show when={!showQuoted()}>
              <button class="quoted-toggle" onClick={() => setShowQuoted(true)}>...</button>
            </Show>
            <Show when={showQuoted()}>
              <button class="quoted-toggle" onClick={() => setShowQuoted(false)}>Hide quoted text</button>
              <pre class="message-text quoted-text">{quotedText}</pre>
            </Show>
          </div>
        </Show>
      </div>

      <div class="compose-footer">
        <button class="btn btn-primary" onClick={sendCompose} disabled={!canSend()}>
          {composeState.isSending ? "Sending..." : "Send"}
        </button>
        <button class="btn btn-secondary" onClick={cancelCompose}>
          Discard
        </button>
      </div>
    </div>
  );
}

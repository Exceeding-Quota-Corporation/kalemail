import { createSignal, Show } from "solid-js";
import {
  composeState,
  addRecipient,
  removeRecipient,
  updateField,
  sendCompose,
  cancelCompose,
} from "../stores/composeStore";
import { splitQuoted } from "../lib/splitQuoted";
import AddressInput from "./AddressInput";

export default function ComposeForm() {
  const [showCcBcc, setShowCcBcc] = createSignal(
    composeState.cc.length > 0 || composeState.bcc.length > 0
  );

  const focusBody = composeState.mode === "reply" || composeState.mode === "reply-all";
  const [showQuoted, setShowQuoted] = createSignal(false);

  // Split initial body into editable + quoted parts
  const initialSplit = splitQuoted(composeState.body);
  const [editableText, setEditableText] = createSignal(initialSplit.original);
  const quotedText = initialSplit.quoted;

  // Keep the full body in sync (editable + quoted)
  function handleBodyInput(value: string) {
    setEditableText(value);
    const full = quotedText ? value + "\n\n" + quotedText : value;
    updateField("body", full);
  }

  const canSend = () => composeState.to.length > 0 && !composeState.isSending;

  return (
    <div class="compose-form">
      <div class="compose-fields">
        <div class="address-row-wrap">
          <AddressInput
            label="To"
            addresses={composeState.to}
            onAdd={(a) => addRecipient("to", a)}
            onRemove={(i) => removeRecipient("to", i)}
            autofocus={!focusBody}
          />
          <Show when={!showCcBcc()}>
            <button class="compose-toggle" onClick={() => setShowCcBcc(true)}>
              Cc Bcc
            </button>
          </Show>
        </div>

        <Show when={showCcBcc()}>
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
          />
        </div>
      </div>

      <div class="compose-body">
        <textarea
          ref={(el) => {
            if (focusBody) requestAnimationFrame(() => { el.focus(); el.setSelectionRange(0, 0); });
          }}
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

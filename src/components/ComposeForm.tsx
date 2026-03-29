import { createSignal, Show } from "solid-js";
import {
  composeState,
  addRecipient,
  removeRecipient,
  updateField,
  sendCompose,
  cancelCompose,
} from "../stores/composeStore";
import AddressInput from "./AddressInput";

export default function ComposeForm() {
  const [showCcBcc, setShowCcBcc] = createSignal(
    composeState.cc.length > 0 || composeState.bcc.length > 0
  );

  const focusBody = composeState.mode === "reply" || composeState.mode === "reply-all";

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
          value={composeState.body}
          onInput={(e) => updateField("body", e.currentTarget.value)}
          onKeyDown={(e) => e.stopPropagation()}
          placeholder="Write your message..."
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

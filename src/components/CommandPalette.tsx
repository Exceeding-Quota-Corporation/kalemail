import { createSignal, createMemo, For, Show } from "solid-js";
import { uiState, closePalette, setView, setActivePane } from "../stores/uiStore";
import { mailState, markUnread } from "../stores/mailStore";
import { startCompose, startReply, startReplyAll, startForward } from "../stores/composeStore";

interface PaletteCommand {
  id: string;
  label: string;
  shortcut?: string;
  action: () => void;
}

const commands: PaletteCommand[] = [
  {
    id: "compose",
    label: "Compose New Message",
    shortcut: "c",
    action: () => {
      startCompose();
      setActivePane("message");
      closePalette();
    },
  },
  {
    id: "reply",
    label: "Reply",
    shortcut: "r",
    action: () => {
      if (mailState.currentMessage) {
        startReply(mailState.currentMessage);
        setActivePane("message");
      }
      closePalette();
    },
  },
  {
    id: "reply-all",
    label: "Reply All",
    shortcut: "R",
    action: () => {
      if (mailState.currentMessage) {
        startReplyAll(mailState.currentMessage);
        setActivePane("message");
      }
      closePalette();
    },
  },
  {
    id: "forward",
    label: "Forward",
    shortcut: "f",
    action: () => {
      if (mailState.currentMessage) {
        startForward(mailState.currentMessage);
        setActivePane("message");
      }
      closePalette();
    },
  },
  {
    id: "mark-unread",
    label: "Mark as Unread",
    shortcut: "u",
    action: () => {
      markUnread();
      closePalette();
    },
  },
  {
    id: "settings",
    label: "Settings",
    action: () => {
      setView("settings");
      closePalette();
    },
  },
  {
    id: "back-to-mail",
    label: "Back to Mail",
    action: () => {
      setView("mail");
      closePalette();
    },
  },
];

export default function CommandPalette() {
  const [query, setQuery] = createSignal("");
  const [selectedIndex, setSelectedIndex] = createSignal(0);
  let inputRef: HTMLInputElement | undefined;

  const filtered = createMemo(() => {
    const q = query().toLowerCase();
    if (!q) return commands;
    return commands.filter((cmd) => cmd.label.toLowerCase().includes(q));
  });

  // Reset selection when filter changes
  const handleInput = (value: string) => {
    setQuery(value);
    setSelectedIndex(0);
  };

  const runSelected = () => {
    const items = filtered();
    if (items[selectedIndex()]) {
      items[selectedIndex()].action();
    }
  };

  const handleKeydown = (e: KeyboardEvent) => {
    const items = filtered();

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setSelectedIndex((i) => Math.min(i + 1, items.length - 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setSelectedIndex((i) => Math.max(i - 1, 0));
        break;
      case "Enter":
        e.preventDefault();
        runSelected();
        break;
      case "Escape":
        e.preventDefault();
        closePalette();
        break;
    }
  };

  const focusInput = (el: HTMLInputElement) => {
    inputRef = el;
    // Reset state and focus when palette opens
    setQuery("");
    setSelectedIndex(0);
    requestAnimationFrame(() => el.focus());
  };

  return (
    <Show when={uiState.paletteOpen}>
      <div class="palette-backdrop" onClick={() => closePalette()}>
        <div class="palette" onClick={(e) => e.stopPropagation()}>
          <input
            ref={focusInput}
            class="palette-input"
            type="text"
            placeholder="Type a command..."
            value={query()}
            onInput={(e) => handleInput(e.currentTarget.value)}
            onKeyDown={handleKeydown}
          />
          <div class="palette-list">
            <For each={filtered()}>
              {(cmd, i) => (
                <div
                  class={`palette-item ${i() === selectedIndex() ? "selected" : ""}`}
                  onMouseEnter={() => setSelectedIndex(i())}
                  onClick={() => cmd.action()}
                >
                  <span class="palette-item-label">{cmd.label}</span>
                  <Show when={cmd.shortcut}>
                    <span class="palette-item-shortcut">{cmd.shortcut}</span>
                  </Show>
                </div>
              )}
            </For>
            <Show when={filtered().length === 0}>
              <div class="palette-empty">No matching commands</div>
            </Show>
          </div>
        </div>
      </div>
    </Show>
  );
}

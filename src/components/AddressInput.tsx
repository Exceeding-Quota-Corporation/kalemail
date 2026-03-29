import { createSignal, For, Show } from "solid-js";
import type { Address } from "../types";
import { commands } from "../lib/commands";

interface AddressInputProps {
  label: string;
  addresses: Address[];
  onAdd: (addr: Address) => void;
  onRemove: (index: number) => void;
  autofocus?: boolean;
}

export default function AddressInput(props: AddressInputProps) {
  const [query, setQuery] = createSignal("");
  const [suggestions, setSuggestions] = createSignal<Address[]>([]);
  const [selectedIndex, setSelectedIndex] = createSignal(0);
  const [showDropdown, setShowDropdown] = createSignal(false);
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let inputRef: HTMLInputElement | undefined;

  function handleInput(value: string) {
    setQuery(value);
    setSelectedIndex(0);

    if (debounceTimer) clearTimeout(debounceTimer);

    if (value.trim().length === 0) {
      setSuggestions([]);
      setShowDropdown(false);
      return;
    }

    debounceTimer = setTimeout(async () => {
      try {
        const results = await commands.searchContacts(value.trim(), 8);
        // Filter out already-added addresses
        const existing = new Set(props.addresses.map((a) => a.addr.toLowerCase()));
        const filtered = results.filter((r) => !existing.has(r.addr.toLowerCase()));
        setSuggestions(filtered);
        setShowDropdown(filtered.length > 0);
      } catch {
        setSuggestions([]);
        setShowDropdown(false);
      }
    }, 150);
  }

  function addFromInput() {
    const raw = query().trim();
    if (!raw) return;
    props.onAdd({ name: null, addr: raw });
    setQuery("");
    setSuggestions([]);
    setShowDropdown(false);
  }

  function selectSuggestion(addr: Address) {
    props.onAdd(addr);
    setQuery("");
    setSuggestions([]);
    setShowDropdown(false);
    inputRef?.focus();
  }

  function handleKeydown(e: KeyboardEvent) {
    e.stopPropagation();

    if (showDropdown()) {
      const items = suggestions();
      switch (e.key) {
        case "ArrowDown":
          e.preventDefault();
          setSelectedIndex((i) => Math.min(i + 1, items.length - 1));
          return;
        case "ArrowUp":
          e.preventDefault();
          setSelectedIndex((i) => Math.max(i - 1, 0));
          return;
        case "Enter":
        case "Tab":
          if (items[selectedIndex()]) {
            e.preventDefault();
            selectSuggestion(items[selectedIndex()]);
            return;
          }
          break;
        case "Escape":
          e.preventDefault();
          setShowDropdown(false);
          return;
      }
    }

    // Enter or comma without dropdown: add raw address
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addFromInput();
      return;
    }

    // Backspace on empty input: remove last chip
    if (e.key === "Backspace" && query() === "" && props.addresses.length > 0) {
      props.onRemove(props.addresses.length - 1);
    }
  }

  function handleBlur() {
    // Delay to allow click on dropdown to register
    setTimeout(() => {
      setShowDropdown(false);
      // Add whatever is in the input as a raw address
      if (query().trim()) addFromInput();
    }, 200);
  }

  function formatAddress(addr: Address): string {
    return addr.name ? `${addr.name} <${addr.addr}>` : addr.addr;
  }

  return (
    <div class="address-row">
      <label class="address-label">{props.label}</label>
      <div class="address-field">
        <div class="address-chips-wrap">
          <For each={props.addresses}>
            {(addr, i) => (
              <span class="address-chip">
                <span class="address-chip-text">{addr.name ?? addr.addr}</span>
                <button
                  class="address-chip-remove"
                  onClick={() => props.onRemove(i())}
                  tabIndex={-1}
                >
                  x
                </button>
              </span>
            )}
          </For>
          <input
            ref={(el) => {
              inputRef = el;
              if (props.autofocus) requestAnimationFrame(() => el.focus());
            }}
            class="address-input"
            type="text"
            value={query()}
            onInput={(e) => handleInput(e.currentTarget.value)}
            onKeyDown={handleKeydown}
            onBlur={handleBlur}
            placeholder={props.addresses.length === 0 ? "Type a name or email..." : ""}
          />
        </div>
        <Show when={showDropdown()}>
          <div class="autocomplete-dropdown">
            <For each={suggestions()}>
              {(addr, i) => (
                <div
                  class={`autocomplete-item ${i() === selectedIndex() ? "selected" : ""}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectSuggestion(addr);
                  }}
                  onMouseEnter={() => setSelectedIndex(i())}
                >
                  <span class="autocomplete-name">{formatAddress(addr)}</span>
                </div>
              )}
            </For>
          </div>
        </Show>
      </div>
    </div>
  );
}

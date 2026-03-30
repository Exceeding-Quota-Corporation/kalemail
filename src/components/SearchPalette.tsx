import { createSignal, For, Show } from "solid-js";
import { uiState, closeSearch, setActivePane } from "../stores/uiStore";
import { selectFolder, selectEnvelope, mailState } from "../stores/mailStore";
import { commands } from "../lib/commands";
import { formatRelativeTime } from "./Timestamp";
import type { Envelope } from "../types";

export default function SearchPalette() {
  const [query, setQuery] = createSignal("");
  const [results, setResults] = createSignal<Envelope[]>([]);
  const [selectedIndex, setSelectedIndex] = createSignal(0);
  const [isSearching, setIsSearching] = createSignal(false);
  const [isRemoteSearching, setIsRemoteSearching] = createSignal(false);
  const [hasSearched, setHasSearched] = createSignal(false);

  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let searchSeq = 0;
  let mouseActive = false;

  function handleInput(value: string) {
    setQuery(value);
    setSelectedIndex(0);

    if (debounceTimer) clearTimeout(debounceTimer);

    if (value.trim().length < 2) {
      setResults([]);
      setHasSearched(false);
      return;
    }

    setIsSearching(true);
    mouseActive = false;
    debounceTimer = setTimeout(async () => {
      const seq = ++searchSeq;
      try {
        const res = await commands.searchMessages(value);
        if (seq === searchSeq) {
          setResults(res);
          setHasSearched(true);
        }
      } finally {
        if (seq === searchSeq) setIsSearching(false);
      }
    }, 150);
  }

  async function triggerRemoteSearch() {
    const q = query();
    if (q.trim().length < 2) return;
    setIsRemoteSearching(true);
    try {
      const remote = await commands.searchMessagesRemote(q);
      // Merge with local results, dedup by id
      const existing = new Set(results().map((e) => e.id));
      const merged = [...results(), ...remote.filter((e) => !existing.has(e.id))];
      merged.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      setResults(merged.slice(0, 50));
    } finally {
      setIsRemoteSearching(false);
    }
  }

  async function selectResult(env: Envelope) {
    closeSearch();
    // Switch folder if needed
    if (env.folder_id !== mailState.selectedFolderId) {
      await selectFolder(env.folder_id);
    }
    setActivePane("message");
    await selectEnvelope(env.id);
  }

  function handleKeydown(e: KeyboardEvent) {
    const items = results();
    const maxIdx = items.length + (showRemoteOption() ? 1 : 0) - 1;

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setSelectedIndex((i) => Math.min(i + 1, maxIdx));
        break;
      case "ArrowUp":
        e.preventDefault();
        setSelectedIndex((i) => Math.max(i - 1, 0));
        break;
      case "Enter":
        e.preventDefault();
        if (selectedIndex() < items.length) {
          selectResult(items[selectedIndex()]);
        } else if (showRemoteOption()) {
          triggerRemoteSearch();
        }
        break;
      case "Escape":
        e.preventDefault();
        closeSearch();
        break;
    }
  }

  const showRemoteOption = () =>
    hasSearched() && !isSearching() && !isRemoteSearching() && query().trim().length >= 2;

  function focusInput(el: HTMLInputElement) {
    setQuery("");
    setResults([]);
    setSelectedIndex(0);
    setHasSearched(false);
    setIsRemoteSearching(false);
    requestAnimationFrame(() => el.focus());
  }

  return (
    <Show when={uiState.searchOpen}>
      <div class="palette-backdrop" onClick={() => closeSearch()}>
        <div class="palette search-palette" onClick={(e) => e.stopPropagation()}>
          <input
            ref={focusInput}
            class="palette-input"
            type="text"
            placeholder="Search messages..."
            value={query()}
            onInput={(e) => handleInput(e.currentTarget.value)}
            onKeyDown={handleKeydown}
            autocomplete="off"
            autocorrect="off"
            autocapitalize="off"
            spellcheck={false}
          />
          <div class="palette-list">
            <For each={results()}>
              {(env, i) => (
                <div
                  class={`search-result-item ${i() === selectedIndex() ? "selected" : ""}`}
                  onMouseMove={() => { mouseActive = true; setSelectedIndex(i()); }}
                  onClick={() => selectResult(env)}
                >
                  <div class="search-result-top">
                    <span class="search-result-from">
                      {env.from?.name ?? env.from?.addr ?? "Unknown"}
                    </span>
                    <span class="search-result-date">
                      {formatRelativeTime(new Date(env.date))}
                    </span>
                  </div>
                  <div class="search-result-subject">{env.subject ?? "(no subject)"}</div>
                  <Show when={env.preview}>
                    <div class="search-result-preview">{env.preview}</div>
                  </Show>
                </div>
              )}
            </For>
            <Show when={showRemoteOption()}>
              <div
                class={`search-remote-prompt ${selectedIndex() === results().length ? "selected" : ""}`}
                onMouseMove={() => { mouseActive = true; setSelectedIndex(results().length); }}
                onClick={triggerRemoteSearch}
              >
                Search on server...
              </div>
            </Show>
            <Show when={isRemoteSearching()}>
              <div class="search-remote-loading">Searching server...</div>
            </Show>
            <Show when={results().length === 0 && hasSearched() && !isSearching()}>
              <div class="palette-empty">No results found</div>
            </Show>
          </div>
        </div>
      </div>
    </Show>
  );
}

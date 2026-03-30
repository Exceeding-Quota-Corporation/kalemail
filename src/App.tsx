import { onMount, onCleanup, For, Show, Switch, Match } from "solid-js";
import { mailState, loadFolders, selectFolder, selectEnvelope, refreshCurrentFolder, orderedFolders, isPrimary, isDanger, deduplicatedEnvelopes } from "./stores/mailStore";
import { uiState, isSyncing, getSyncText, getFlashText, getFlashType, setActivePane, handleSyncEvent } from "./stores/uiStore";
import { composeState } from "./stores/composeStore";
import { initSettings } from "./stores/settingsStore";
import { onNewMail, onSyncEvent } from "./lib/events";
import { initKeyboardHandler } from "./keyboard/handler";
import CommandPalette from "./components/CommandPalette";
import SearchPalette from "./components/SearchPalette";
import ComposeForm from "./components/ComposeForm";
import ThreadView from "./components/ThreadView";
import Timestamp from "./components/Timestamp";
import SettingsView from "./components/SettingsView";

function App() {
  onMount(async () => {
    initKeyboardHandler();
    initSettings();
    await loadFolders();

    const unlistenMail = await onNewMail(async () => {
      await refreshCurrentFolder();
    });

    const unlistenSync = await onSyncEvent((event) => {
      handleSyncEvent(event);
    });

    onCleanup(() => {
      unlistenMail();
      unlistenSync();
    });
  });

  return (
    <div class="app">
      <Switch>
        <Match when={uiState.currentView === "mail"}>
          <MailView />
        </Match>
        <Match when={uiState.currentView === "settings"}>
          <SettingsView />
        </Match>
      </Switch>

      <div class="status-bar">
        <span>Cmd+K commands</span>
        <Show when={uiState.currentView === "mail" && !composeState.isComposing}>
          <span>j/k navigate</span>
          <span>h/l panes</span>
          <span>Enter open</span>
          <span>c compose</span>
          <span>/ search</span>
          <span>Esc back</span>
        </Show>
        <Show when={composeState.isComposing}>
          <span>Cmd+Enter send</span>
          <span>Esc discard</span>
        </Show>
        <span class="status-sync">
          <Show when={getFlashText()}>
            <span class={`status-dot ${getFlashType()}`} />
            <span>{getFlashText()}</span>
          </Show>
          <Show when={!getFlashText() && isSyncing()}>
            <span class="sync-dot" />
          </Show>
          <Show when={!getFlashText()}>
            {getSyncText()}
          </Show>
        </span>
      </div>

      <CommandPalette />
      <SearchPalette />
    </div>
  );
}

function primaryFolders(folders: import("./types").Folder[]) {
  return orderedFolders(folders).filter(isPrimary);
}

function secondaryFolders(folders: import("./types").Folder[]) {
  return folders.filter((f) => !isPrimary(f) && !isDanger(f));
}

function dangerZoneFolders(folders: import("./types").Folder[]) {
  return folders.filter(isDanger);
}

function MailView() {
  return (
    <div class="panes">
      <div class={`pane folder-pane ${uiState.activePane === "folders" ? "focused" : ""}`}>
        <div class="pane-header">Folders</div>
        <div class="folder-list">
          <For each={primaryFolders(mailState.folders)}>
            {(folder) => (
              <div
                class={`folder-item ${folder.id === mailState.selectedFolderId ? "selected" : ""}`}
                onClick={() => {
                  setActivePane("folders");
                  selectFolder(folder.id);
                }}
              >
                <span class="folder-name">{folder.name}</span>
                <span class="folder-counts">
                  <Show when={folder.unread_count > 0}>
                    <span class="folder-badge unread">{folder.unread_count}</span>
                  </Show>
                  <Show when={folder.total_count > 0}>
                    <span class="folder-badge total">{folder.total_count}</span>
                  </Show>
                </span>
              </div>
            )}
          </For>
          <Show when={secondaryFolders(mailState.folders).length > 0}>
            <div class="folder-divider" />
            <For each={secondaryFolders(mailState.folders)}>
              {(folder) => (
                <div
                  class={`folder-item ${folder.id === mailState.selectedFolderId ? "selected" : ""}`}
                  onClick={() => {
                    setActivePane("folders");
                    selectFolder(folder.id);
                  }}
                >
                  <span class="folder-name">{folder.name}</span>
                  <Show when={folder.unread_count > 0}>
                    <span class="folder-badge">{folder.unread_count}</span>
                  </Show>
                </div>
              )}
            </For>
          </Show>
          <Show when={dangerZoneFolders(mailState.folders).length > 0}>
            <div class="folder-divider" />
            <For each={dangerZoneFolders(mailState.folders)}>
              {(folder) => (
                <div
                  class={`folder-item ${folder.id === mailState.selectedFolderId ? "selected" : ""}`}
                  onClick={() => {
                    setActivePane("folders");
                    selectFolder(folder.id);
                  }}
                >
                  <span class="folder-name">{folder.name}</span>
                  <Show when={folder.unread_count > 0}>
                    <span class="folder-badge">{folder.unread_count}</span>
                  </Show>
                </div>
              )}
            </For>
          </Show>
          <Show when={mailState.folders.length === 0}>
            <div class="empty-state-small">No folders</div>
          </Show>
        </div>
      </div>

      <div class={`pane message-list-pane ${uiState.activePane === "list" ? "focused" : ""}`}>
        <div class="pane-header">
          {mailState.folders.find((f) => f.id === mailState.selectedFolderId)?.name ?? "Messages"}
        </div>
        <div class="message-list">
          <For each={deduplicatedEnvelopes()}>
            {(env) => (
              <div
                class={`message-item ${env.id === mailState.selectedEnvelopeId ? "selected" : ""} ${!env.is_read ? "unread" : ""}`}
                onClick={() => {
                  setActivePane("list");
                  selectEnvelope(env.id);
                }}
              >
                <div class="message-row-top">
                  <div class="message-from">
                    {env.from?.name ?? env.from?.addr ?? "Unknown"}
                  </div>
                  <div class="message-date">
                    <Timestamp date={env.date} />
                  </div>
                </div>
                <div class="message-subject">{env.subject ?? "(no subject)"}</div>
                <div class="message-preview">{env.preview ?? ""}</div>
              </div>
            )}
          </For>
          <Show when={mailState.envelopes.length === 0 && !mailState.isLoadingEnvelopes}>
            <div class="empty-state">No messages</div>
          </Show>
          <Show when={mailState.isLoadingEnvelopes}>
            <div class="empty-state">Loading...</div>
          </Show>
        </div>
      </div>

      <div class={`pane message-view-pane ${uiState.activePane === "message" ? "focused" : ""}`}>
        <div class="pane-header">
          {composeState.isComposing
            ? composeState.mode === "new"
              ? "New Message"
              : composeState.mode === "forward"
              ? "Forward"
              : "Reply"
            : "Message"}
        </div>
        <Show when={composeState.isComposing && (composeState.mode === "new" || composeState.mode === "forward")} fallback={
          <Show when={mailState.threadMessages.length > 0} fallback={
            <Show when={mailState.isLoadingMessage} fallback={
              <div class="empty-state">Select a message to read</div>
            }>
              <div class="empty-state">Loading...</div>
            </Show>
          }>
            <ThreadView />
          </Show>
        }>
          <ComposeForm />
        </Show>
      </div>
    </div>
  );
}

export default App;

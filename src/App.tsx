import { onMount, onCleanup, For, Show, Switch, Match } from "solid-js";
import { mailState, loadFolders, selectFolder, selectEnvelope, refreshCurrentFolder, orderedFolders, isPrimary, isDanger } from "./stores/mailStore";
import { uiState, isSyncing, getSyncText, setActivePane, handleSyncEvent } from "./stores/uiStore";
import { onNewMail, onSyncEvent } from "./lib/events";
import { initKeyboardHandler } from "./keyboard/handler";
import CommandPalette from "./components/CommandPalette";
import SettingsView from "./components/SettingsView";

function App() {
  onMount(async () => {
    initKeyboardHandler();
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
        <Show when={uiState.currentView === "mail"}>
          <span>j/k navigate</span>
          <span>h/l panes</span>
          <span>Enter open</span>
          <span>Esc back</span>
        </Show>
        <span class="status-sync">
          <Show when={isSyncing()}>
            <span class="sync-dot" />
          </Show>
          {getSyncText()}
        </span>
      </div>

      <CommandPalette />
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
                <Show when={folder.unread_count > 0}>
                  <span class="folder-badge">{folder.unread_count}</span>
                </Show>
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
          <For each={mailState.envelopes}>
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
                    {new Date(env.date).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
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
        <div class="pane-header">Message</div>
        <Show when={mailState.currentMessage} fallback={
          <div class="empty-state">Select a message to read</div>
        }>
          {(msg) => (
            <div class="message-view">
              <div class="message-view-header">
                <div class="message-view-subject">{msg().envelope.subject ?? "(no subject)"}</div>
                <div class="message-view-from">
                  From: {msg().envelope.from?.name ?? ""} &lt;{msg().envelope.from?.addr ?? ""}&gt;
                </div>
                <div class="message-view-date">
                  {new Date(msg().envelope.date).toLocaleString()}
                </div>
              </div>
              <div class="message-view-body">
                <Show when={msg().text_body} fallback={
                  <Show when={mailState.isLoadingMessage}>
                    <div class="empty-state">Loading...</div>
                  </Show>
                }>
                  <pre class="message-text">{msg().text_body}</pre>
                </Show>
              </div>
            </div>
          )}
        </Show>
      </div>
    </div>
  );
}

export default App;

import { createSignal } from "solid-js";

function App() {
  const [activePane, setActivePane] = createSignal<"folders" | "list" | "message">("list");

  return (
    <div class="app">
      <div class="panes">
        <div class={`pane folder-pane ${activePane() === "folders" ? "focused" : ""}`}>
          <div class="pane-header">Folders</div>
          <div class="folder-list">
            <div class="folder-item selected">Inbox</div>
            <div class="folder-item">Sent</div>
            <div class="folder-item">Drafts</div>
            <div class="folder-item">Trash</div>
          </div>
        </div>
        <div class={`pane message-list-pane ${activePane() === "list" ? "focused" : ""}`}>
          <div class="pane-header">Inbox</div>
          <div class="empty-state">No messages yet</div>
        </div>
        <div class={`pane message-view-pane ${activePane() === "message" ? "focused" : ""}`}>
          <div class="pane-header">Message</div>
          <div class="empty-state">Select a message to read</div>
        </div>
      </div>
      <div class="status-bar">
        <span>j/k navigate</span>
        <span>Enter open</span>
        <span>c compose</span>
        <span>/ search</span>
      </div>
    </div>
  );
}

export default App;

import { mailState, selectFolder, selectEnvelope, clearEnvelopeSelection, refreshCurrentFolder, archiveSelected, orderedFolders } from "../stores/mailStore";
import { uiState, setActivePane, setView, openPalette, closePalette } from "../stores/uiStore";
import { log } from "../lib/debug";

export function initKeyboardHandler() {
  // Remove previous listener to prevent HMR stacking.
  // Store ref on window so we can remove it across module reloads.
  const w = window as any;
  if (w.__kalemailKeyHandler) {
    document.removeEventListener("keydown", w.__kalemailKeyHandler, true);
  }
  w.__kalemailKeyHandler = handleKeydown;
  document.addEventListener("keydown", handleKeydown, true);
  log("keyboard", "handler registered (capture phase)");
}

function handleKeydown(e: KeyboardEvent) {
  log("keyboard", "keydown", {
    key: e.key,
    code: e.code,
    meta: e.metaKey,
    ctrl: e.ctrlKey,
    shift: e.shiftKey,
    target: (e.target as HTMLElement)?.tagName,
    paletteOpen: uiState.paletteOpen,
    currentView: uiState.currentView,
  });

  // Cmd+R / Ctrl+R refresh (prevent browser reload)
  const isCmdR =
    (e.metaKey || e.ctrlKey) &&
    !e.shiftKey &&
    (e.key === "r" || e.key === "R" || e.code === "KeyR");
  if (isCmdR) {
    e.preventDefault();
    e.stopPropagation();
    log("keyboard", "Cmd+R -> refresh");
    refreshCurrentFolder();
    return;
  }

  // Cmd+K / Ctrl+K always toggles palette
  const isCmdK =
    (e.metaKey || e.ctrlKey) &&
    (e.key === "k" || e.key === "K" || e.code === "KeyK");
  if (isCmdK) {
    e.preventDefault();
    e.stopPropagation();
    if (uiState.paletteOpen) {
      log("keyboard", "Cmd+K -> closing palette");
      closePalette();
    } else {
      log("keyboard", "Cmd+K -> opening palette");
      openPalette();
    }
    return;
  }

  // When palette is open, only handle Escape to close it
  if (uiState.paletteOpen) {
    if (e.key === "Escape") {
      e.preventDefault();
      log("keyboard", "Escape -> closing palette");
      closePalette();
    } else {
      log("keyboard", "palette open, ignoring key", e.key);
    }
    return;
  }

  // Escape is always a "back" action regardless of context
  if (e.key === "Escape") {
    e.preventDefault();
    handleEscape();
    return;
  }

  // Skip vim keys when typing in inputs
  const tag = (e.target as HTMLElement)?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    log("keyboard", "in input, ignoring", tag);
    return;
  }

  // Vim keys only apply on the mail view
  if (uiState.currentView !== "mail") {
    log("keyboard", "non-mail view, ignoring", uiState.currentView);
    return;
  }

  switch (e.key) {
    case "j":
    case "ArrowDown":
      e.preventDefault();
      log("keyboard", `${e.key} -> move down`);
      moveSelection(1);
      break;
    case "k":
    case "ArrowUp":
      e.preventDefault();
      log("keyboard", `${e.key} -> move up`);
      moveSelection(-1);
      break;
    case "Enter":
      log("keyboard", "Enter -> open");
      openSelected();
      break;
    case "h":
    case "ArrowLeft":
      log("keyboard", `${e.key} -> pane left`);
      movePaneLeft();
      break;
    case "l":
    case "ArrowRight":
      log("keyboard", `${e.key} -> pane right`);
      movePaneRight();
      break;
    case "e":
      log("keyboard", "e -> archive");
      archiveSelected();
      break;
  }
}

function moveSelection(delta: number) {
  if (uiState.activePane === "folders") {
    const sorted = orderedFolders(mailState.folders);
    const idx = sorted.findIndex(
      (f) => f.id === mailState.selectedFolderId
    );
    const next = Math.max(0, Math.min(idx + delta, sorted.length - 1));
    if (sorted[next]) {
      selectFolder(sorted[next].id);
    }
  } else if (uiState.activePane === "list") {
    const idx = mailState.envelopes.findIndex(
      (e) => e.id === mailState.selectedEnvelopeId
    );
    const next = Math.max(0, Math.min(idx + delta, mailState.envelopes.length - 1));
    if (mailState.envelopes[next]) {
      selectEnvelope(mailState.envelopes[next].id);
    }
  }
}

function openSelected() {
  if (uiState.activePane === "list" && mailState.selectedEnvelopeId !== null) {
    setActivePane("message");
  }
}

function movePaneLeft() {
  if (uiState.activePane === "message") {
    setActivePane("list");
  } else if (uiState.activePane === "list") {
    setActivePane("folders");
    clearEnvelopeSelection();
    // Auto-select current folder if nothing selected
    if (mailState.selectedFolderId === null && mailState.folders.length > 0) {
      selectFolder(mailState.folders[0].id);
    }
  }
}

function movePaneRight() {
  if (uiState.activePane === "folders") {
    // Only move to list if there are messages to select
    if (mailState.envelopes.length === 0) return;
    setActivePane("list");
    if (mailState.selectedEnvelopeId === null) {
      selectEnvelope(mailState.envelopes[0].id);
    }
  } else if (uiState.activePane === "list") {
    // Only move to message pane if a message is selected
    if (mailState.selectedEnvelopeId === null) return;
    setActivePane("message");
  }
}

function handleEscape() {
  // Walk back: non-mail view -> mail, message pane -> list, list -> list (no-op)
  if (uiState.currentView !== "mail") {
    log("keyboard", `Escape -> back to mail from ${uiState.currentView}`);
    setView("mail");
  } else if (uiState.activePane === "message") {
    log("keyboard", "Escape -> message pane to list");
    setActivePane("list");
  } else {
    log("keyboard", "Escape -> already at root, no-op");
  }
}

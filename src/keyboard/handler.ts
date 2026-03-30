import { mailState, selectFolder, selectEnvelope, clearEnvelopeSelection, refreshCurrentFolder, archiveSelected, orderedFolders, deduplicatedEnvelopes, moveThreadFocus, toggleThreadExpand } from "../stores/mailStore";
import { uiState, setActivePane, setView, openPalette, closePalette, openSearch, closeSearch } from "../stores/uiStore";
import { composeState, startCompose, startReply, startReplyAll, startForward, sendCompose, cancelCompose } from "../stores/composeStore";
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

  // When search is open, only handle Escape to close it
  if (uiState.searchOpen) {
    if (e.key === "Escape") {
      e.preventDefault();
      log("keyboard", "Escape -> closing search");
      closeSearch();
    }
    return;
  }

  // Ctrl/Cmd+Enter to send (works even from within inputs)
  if (composeState.isComposing && (e.metaKey || e.ctrlKey) && e.key === "Enter") {
    e.preventDefault();
    e.stopPropagation();
    log("keyboard", "Cmd+Enter -> send compose");
    sendCompose();
    return;
  }

  // Escape while composing
  if (composeState.isComposing && e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    log("keyboard", "Escape -> cancel compose");
    cancelCompose();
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
    case "c":
      log("keyboard", "c -> compose");
      startCompose();
      setActivePane("message");
      break;
    case "r":
      if (mailState.currentMessage) {
        log("keyboard", "r -> reply");
        startReply(mailState.currentMessage);
        setActivePane("message");
      }
      break;
    case "R":
      if (mailState.currentMessage) {
        log("keyboard", "R -> reply all");
        startReplyAll(mailState.currentMessage);
        setActivePane("message");
      }
      break;
    case "f":
      if (mailState.currentMessage) {
        log("keyboard", "f -> forward");
        startForward(mailState.currentMessage);
        setActivePane("message");
      }
      break;
    case "/":
      e.preventDefault();
      log("keyboard", "/ -> open search");
      openSearch();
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
    const deduped = deduplicatedEnvelopes();
    const idx = deduped.findIndex(
      (e) => e.id === mailState.selectedEnvelopeId
    );
    const next = Math.max(0, Math.min(idx + delta, deduped.length - 1));
    if (deduped[next]) {
      selectEnvelope(deduped[next].id);
    }
  } else if (uiState.activePane === "message") {
    moveThreadFocus(delta);
  }
}

function openSelected() {
  if (uiState.activePane === "list" && mailState.selectedEnvelopeId !== null) {
    setActivePane("message");
  } else if (uiState.activePane === "message") {
    toggleThreadExpand();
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
    const deduped = deduplicatedEnvelopes();
    // Only move to list if there are messages to select
    if (deduped.length === 0) return;
    setActivePane("list");
    if (mailState.selectedEnvelopeId === null) {
      selectEnvelope(deduped[0].id);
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

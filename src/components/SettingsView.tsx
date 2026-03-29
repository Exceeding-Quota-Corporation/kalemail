import { setView } from "../stores/uiStore";

export default function SettingsView() {
  return (
    <div class="settings-view">
      <div class="settings-header">
        <h2 class="settings-title">Settings</h2>
        <button class="settings-back" onClick={() => setView("mail")}>
          Back
        </button>
      </div>
      <div class="settings-content">
        <div class="settings-section">
          <h3 class="settings-section-title">Accounts</h3>
          <p class="settings-description">
            No accounts configured. Account setup coming soon.
          </p>
        </div>
      </div>
    </div>
  );
}

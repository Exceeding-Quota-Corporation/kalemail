import { createSignal } from "solid-js";
import { setView } from "../stores/uiStore";
import { commands } from "../lib/commands";
import { loadFolders } from "../stores/mailStore";

export default function SettingsView() {
  const [displayName, setDisplayName] = createSignal("");
  const [email, setEmail] = createSignal("");
  const [imapHost, setImapHost] = createSignal("127.0.0.1");
  const [imapPort, setImapPort] = createSignal(1143);
  const [smtpHost, setSmtpHost] = createSignal("127.0.0.1");
  const [smtpPort, setSmtpPort] = createSignal(1025);
  const [username, setUsername] = createSignal("");
  const [password, setPassword] = createSignal("");

  const [testStatus, setTestStatus] = createSignal<"idle" | "testing" | "success" | "failed">("idle");
  const [addStatus, setAddStatus] = createSignal<"idle" | "adding" | "success" | "failed">("idle");
  const [errorMsg, setErrorMsg] = createSignal("");

  const handleTest = async () => {
    setTestStatus("testing");
    setErrorMsg("");
    try {
      const ok = await commands.testConnection({
        imapHost: imapHost(),
        imapPort: imapPort(),
        username: username(),
        password: password(),
      });
      setTestStatus(ok ? "success" : "failed");
      if (!ok) setErrorMsg("Connection failed. Check host, port, and credentials.");
    } catch (e) {
      setTestStatus("failed");
      setErrorMsg(String(e));
    }
  };

  const handleAdd = async () => {
    setAddStatus("adding");
    setErrorMsg("");
    try {
      await commands.addAccount({
        displayName: displayName(),
        email: email(),
        imapHost: imapHost(),
        imapPort: imapPort(),
        smtpHost: smtpHost(),
        smtpPort: smtpPort(),
        username: username(),
        password: password(),
      });
      setAddStatus("success");

      // Refresh folders and switch to mail view
      await loadFolders();
      setView("mail");
    } catch (e) {
      setAddStatus("failed");
      setErrorMsg(String(e));
    }
  };

  const canSubmit = () =>
    displayName().trim() !== "" &&
    email().trim() !== "" &&
    username().trim() !== "" &&
    password().trim() !== "";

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
          <h3 class="settings-section-title">Add Account</h3>
          <p class="settings-description">
            Connect to ProtonMail Bridge or any IMAP/SMTP server.
          </p>

          <div class="form">
            <div class="form-row">
              <label class="form-label">Display Name</label>
              <input
                class="form-input"
                type="text"
                placeholder="Kyle Kirwan"
                value={displayName()}
                onInput={(e) => setDisplayName(e.currentTarget.value)}
              />
            </div>

            <div class="form-row">
              <label class="form-label">Email Address</label>
              <input
                class="form-input"
                type="email"
                placeholder="you@protonmail.com"
                value={email()}
                onInput={(e) => setEmail(e.currentTarget.value)}
              />
            </div>

            <div class="form-divider" />

            <div class="form-row-pair">
              <div class="form-row">
                <label class="form-label">IMAP Host</label>
                <input
                  class="form-input"
                  type="text"
                  value={imapHost()}
                  onInput={(e) => setImapHost(e.currentTarget.value)}
                />
              </div>
              <div class="form-row form-row-narrow">
                <label class="form-label">IMAP Port</label>
                <input
                  class="form-input"
                  type="number"
                  value={imapPort()}
                  onInput={(e) => setImapPort(parseInt(e.currentTarget.value) || 0)}
                />
              </div>
            </div>

            <div class="form-row-pair">
              <div class="form-row">
                <label class="form-label">SMTP Host</label>
                <input
                  class="form-input"
                  type="text"
                  value={smtpHost()}
                  onInput={(e) => setSmtpHost(e.currentTarget.value)}
                />
              </div>
              <div class="form-row form-row-narrow">
                <label class="form-label">SMTP Port</label>
                <input
                  class="form-input"
                  type="number"
                  value={smtpPort()}
                  onInput={(e) => setSmtpPort(parseInt(e.currentTarget.value) || 0)}
                />
              </div>
            </div>

            <div class="form-divider" />

            <div class="form-row">
              <label class="form-label">Username</label>
              <input
                class="form-input"
                type="text"
                placeholder="you@protonmail.com"
                value={username()}
                onInput={(e) => setUsername(e.currentTarget.value)}
              />
            </div>

            <div class="form-row">
              <label class="form-label">Password</label>
              <input
                class="form-input"
                type="password"
                placeholder="Bridge password (not your ProtonMail password)"
                value={password()}
                onInput={(e) => setPassword(e.currentTarget.value)}
              />
            </div>

            {errorMsg() && <div class="form-error">{errorMsg()}</div>}

            <div class="form-actions">
              <button
                class="btn btn-secondary"
                onClick={handleTest}
                disabled={!canSubmit() || testStatus() === "testing"}
              >
                {testStatus() === "testing"
                  ? "Testing..."
                  : testStatus() === "success"
                  ? "Connected"
                  : "Test Connection"}
              </button>
              <button
                class="btn btn-primary"
                onClick={handleAdd}
                disabled={!canSubmit() || addStatus() === "adding"}
              >
                {addStatus() === "adding" ? "Adding..." : "Add Account"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

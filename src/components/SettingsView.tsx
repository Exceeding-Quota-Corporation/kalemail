import { createSignal, onMount } from "solid-js";
import { setView } from "../stores/uiStore";
import { commands } from "../lib/commands";
import { loadFolders } from "../stores/mailStore";
import { textOnlyMode, setTextOnlyMode, loadExternalImages, setLoadExternalImages } from "../stores/settingsStore";

type Security = "starttls" | "tls" | "none";

export default function SettingsView() {
  const [maxMessages, setMaxMessages] = createSignal(500);

  onMount(async () => {
    const val = await commands.getSetting("max_sync_messages");
    if (val) setMaxMessages(parseInt(val) || 500);
  });

  const handleMaxMessagesChange = async (value: number) => {
    setMaxMessages(value);
    await commands.setSetting("max_sync_messages", value.toString());
  };

  const [host, setHost] = createSignal("127.0.0.1");
  const [port, setPort] = createSignal(1143);
  const [username, setUsername] = createSignal("");
  const [password, setPassword] = createSignal("");
  const [security, setSecurity] = createSignal<Security>("starttls");

  const [testStatus, setTestStatus] = createSignal<"idle" | "testing" | "success" | "failed">("idle");
  const [addStatus, setAddStatus] = createSignal<"idle" | "adding" | "success" | "failed">("idle");
  const [errorMsg, setErrorMsg] = createSignal("");

  const handleTest = async () => {
    setTestStatus("testing");
    setErrorMsg("");
    try {
      const ok = await commands.testConnection({
        imapHost: host(),
        imapPort: port(),
        username: username(),
        password: password(),
      });
      setTestStatus(ok ? "success" : "failed");
      if (!ok) setErrorMsg("Connection failed. Check your settings.");
    } catch (e) {
      setTestStatus("failed");
      setErrorMsg(String(e));
    }
  };

  const handleAdd = async () => {
    setAddStatus("adding");
    setErrorMsg("");
    try {
      // Derive SMTP from IMAP — Bridge uses same host, port 1025
      const smtpPort = host() === "127.0.0.1" ? 1025 : 587;

      await commands.addAccount({
        displayName: username(),
        email: username(),
        imapHost: host(),
        imapPort: port(),
        smtpHost: host(),
        smtpPort: smtpPort,
        username: username(),
        password: password(),
      });
      setAddStatus("success");

      await loadFolders();
      setView("mail");
    } catch (e) {
      setAddStatus("failed");
      setErrorMsg(String(e));
    }
  };

  const canSubmit = () =>
    host().trim() !== "" &&
    port() > 0 &&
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
            Connect to ProtonMail Bridge or any IMAP server.
          </p>

          <div class="form">
            <div class="form-row-pair">
              <div class="form-row">
                <label class="form-label">Hostname</label>
                <input
                  class="form-input"
                  type="text"
                  placeholder="127.0.0.1"
                  value={host()}
                  onInput={(e) => setHost(e.currentTarget.value)}
                />
              </div>
              <div class="form-row form-row-narrow">
                <label class="form-label">Port</label>
                <input
                  class="form-input"
                  type="number"
                  value={port()}
                  onInput={(e) => setPort(parseInt(e.currentTarget.value) || 0)}
                />
              </div>
            </div>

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
                placeholder="Bridge password"
                value={password()}
                onInput={(e) => setPassword(e.currentTarget.value)}
              />
            </div>

            <div class="form-row">
              <label class="form-label">Security</label>
              <div class="form-radio-group">
                <label class="form-radio">
                  <input
                    type="radio"
                    name="security"
                    checked={security() === "starttls"}
                    onChange={() => setSecurity("starttls")}
                  />
                  <span>STARTTLS</span>
                </label>
                <label class="form-radio">
                  <input
                    type="radio"
                    name="security"
                    checked={security() === "tls"}
                    onChange={() => setSecurity("tls")}
                  />
                  <span>TLS/SSL</span>
                </label>
                <label class="form-radio">
                  <input
                    type="radio"
                    name="security"
                    checked={security() === "none"}
                    onChange={() => setSecurity("none")}
                  />
                  <span>None</span>
                </label>
              </div>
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

        <div class="settings-section">
          <h3 class="settings-section-title">Email Display</h3>
          <p class="settings-description">
            Control how email content is rendered.
          </p>
          <div class="form">
            <div class="form-row">
              <label class="form-checkbox">
                <input
                  type="checkbox"
                  checked={textOnlyMode()}
                  onChange={(e) => setTextOnlyMode(e.currentTarget.checked)}
                />
                <span>Text-only mode</span>
              </label>
              <p class="settings-hint">Always display emails as plain text, even when HTML is available.</p>
            </div>
            <div class="form-row">
              <label class="form-checkbox">
                <input
                  type="checkbox"
                  checked={loadExternalImages()}
                  onChange={(e) => setLoadExternalImages(e.currentTarget.checked)}
                />
                <span>Load external images</span>
              </label>
              <p class="settings-hint">Automatically load remote images. When off, external images are blocked to prevent tracking.</p>
            </div>
          </div>
        </div>

        <div class="settings-section">
          <h3 class="settings-section-title">Sync</h3>
          <p class="settings-description">
            Maximum number of messages to sync per folder.
          </p>

          <div class="form">
            <div class="form-row">
              <label class="form-label">Messages per folder</label>
              <div class="form-radio-group">
                {[100, 250, 500, 1000, 2500].map((n) => (
                  <label class="form-radio">
                    <input
                      type="radio"
                      name="maxMessages"
                      checked={maxMessages() === n}
                      onChange={() => handleMaxMessagesChange(n)}
                    />
                    <span>{n.toLocaleString()}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

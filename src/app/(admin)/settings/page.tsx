import styles from "../style.module.css";

interface SettingsPageProps {
  searchParams: Promise<{ tab?: string }>;
}

const TABS = [
  { id: "general", title: "General" },
  { id: "notifications", title: "Notifications" },
  { id: "maintenance", title: "Maintenance" },
] as const;

export default async function SettingsPage({
  searchParams,
}: SettingsPageProps) {
  const { tab = "general" } = await searchParams;
  const activeTab = TABS.find((t) => t.id === tab) ? tab : "general";

  return (
    <div>
      <header className={styles["admin-header"]}>
        <h1 className={styles["admin-title"]}>Settings</h1>
        <p className={styles["admin-subtitle"]}>
          Configure platform-wide settings, notifications, and maintenance
          options.
        </p>
      </header>
      <nav className={styles["admin-tabs"]} aria-label="Settings sections">
        {TABS.map((t) => (
          <a
            key={t.id}
            href={`/admin/settings?tab=${t.id}`}
            className={`${styles["admin-tab"]} ${activeTab === t.id ? styles["admin-tab-active"] : ""}`}
          >
            {t.title}
          </a>
        ))}
      </nav>{" "}
      {activeTab === "general" && (
        <section className={styles["admin-section"]}>
          <h2 className={styles["admin-section-title"]}>General Settings</h2>
          <form className={styles["settings-form"]}>
            <div className={styles["setting-row"]}>
              <label
                htmlFor="platform-name"
                className={styles["setting-label"]}
              >
                Platform Name
              </label>
              <input
                id="platform-name"
                type="text"
                defaultValue="Migration Master"
                className={styles["setting-input"]}
                disabled
              />
            </div>

            <div className={styles["setting-row"]}>
              <label
                htmlFor="support-email"
                className={styles["setting-label"]}
              >
                Support Email
              </label>
              <input
                id="support-email"
                type="email"
                defaultValue="support@migrationmaster.online"
                className={styles["setting-input"]}
              />
            </div>

            <div className={styles["setting-row"]}>
              <label
                htmlFor="default-currency"
                className={styles["setting-label"]}
              >
                Default Currency
              </label>
              <select
                id="default-currency"
                className={styles["setting-select"]}
              >
                <option value="USD">USD ($)</option>
                <option value="INR" selected>
                  INR (₹)
                </option>
              </select>
            </div>

            <div className={styles["setting-row"]}>
              <label
                htmlFor="session-timeout"
                className={styles["setting-label"]}
              >
                Session Timeout (minutes)
              </label>
              <input
                id="session-timeout"
                type="number"
                min="15"
                max="1440"
                defaultValue="60"
                className={styles["setting-input"]}
              />
            </div>

            <button
              type="submit"
              className={`${styles["admin-btn"]} ${styles["admin-btn-primary"]}`}
            >
              Save General Settings
            </button>
          </form>
        </section>
      )}
      {activeTab === "notifications" && (
        <section className={styles["admin-section"]}>
          <h2 className={styles["admin-section-title"]}>
            Notification Settings
          </h2>
          <form className={styles["settings-form"]}>
            <fieldset className={styles["setting-group"]}>
              <legend className={styles["setting-legend"]}>
                Admin Notification Recipients
              </legend>
              <div className={styles["setting-row"]}>
                <label
                  htmlFor="admin-email"
                  className={styles["setting-label"]}
                >
                  Primary Admin Email
                </label>
                <input
                  id="admin-email"
                  type="email"
                  defaultValue="admin@migrationmaster.online"
                  className={styles["setting-input"]}
                />
              </div>
              <div className={styles["setting-row"]}>
                <label
                  htmlFor="personal-email"
                  className={styles["setting-label"]}
                >
                  Personal Backup Email
                </label>
                <input
                  id="personal-email"
                  type="email"
                  defaultValue="rupam.krishna999@gmail.com"
                  className={styles["setting-input"]}
                />
              </div>
              <div className={styles["setting-row"]}>
                <label htmlFor="from-email" className={styles["setting-label"]}>
                  From Address
                </label>
                <input
                  id="from-email"
                  type="text"
                  defaultValue="Migration Master <notifications@migrationmaster.online>"
                  className={styles["setting-input"]}
                />
              </div>
            </fieldset>

            <fieldset className={styles["setting-group"]}>
              <legend className={styles["setting-legend"]}>
                Event Notifications
              </legend>
              <div className={styles["toggle-group"]}>
                {[
                  { id: "notify-credit-purchase", label: "Credit purchases" },
                  { id: "notify-signup", label: "New user signups" },
                  { id: "notify-export-complete", label: "Export completions" },
                  {
                    id: "notify-migration-complete",
                    label: "Migration completions",
                  },
                  { id: "notify-payment-failed", label: "Failed payments" },
                  { id: "notify-high-value", label: "High-value signups" },
                ].map((item) => (
                  <label key={item.id} className={styles["toggle-label"]}>
                    <input
                      type="checkbox"
                      id={item.id}
                      defaultChecked
                      className={styles["toggle-input"]}
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <button
              type="submit"
              className={`${styles["admin-btn"]} ${styles["admin-btn-primary"]}`}
            >
              Save Notification Settings
            </button>
          </form>
        </section>
      )}
      {activeTab === "maintenance" && (
        <section className={styles["admin-section"]}>
          <h2 className={styles["admin-section-title"]}>
            Maintenance & Safety
          </h2>
          <form className={styles["settings-form"]}>
            <fieldset className={styles["setting-group"]}>
              <legend className={styles["setting-legend"]}>
                Maintenance Mode
              </legend>
              <label className={styles["toggle-label"]}>
                <input
                  type="checkbox"
                  id="maintenance-mode"
                  className={styles["toggle-input"]}
                />
                <span>
                  Enable maintenance mode (blocks all non-admin access)
                </span>
              </label>
            </fieldset>

            <fieldset className={styles["setting-group"]}>
              <legend className={styles["setting-legend"]}>
                Data Retention
              </legend>
              <div className={styles["setting-row"]}>
                <label
                  htmlFor="retention-days"
                  className={styles["setting-label"]}
                >
                  Export job retention (days)
                </label>
                <input
                  id="retention-days"
                  type="number"
                  min="1"
                  max="365"
                  defaultValue="30"
                  className={styles["setting-input"]}
                />
              </div>
              <div className={styles["setting-row"]}>
                <label
                  htmlFor="cleanup-schedule"
                  className={styles["setting-label"]}
                >
                  Cleanup schedule (cron)
                </label>
                <input
                  id="cleanup-schedule"
                  type="text"
                  defaultValue="0 3 * * *"
                  className={styles["setting-input"]}
                  placeholder="e.g., 0 3 * * * (daily 3 AM)"
                />
              </div>
            </fieldset>

            <fieldset className={styles["setting-group"]}>
              <legend className={styles["setting-legend"]}>Danger Zone</legend>
              <div className={styles["danger-buttons"]}>
                <button
                  type="button"
                  className={`${styles["admin-btn"]} ${styles["admin-btn-danger"]}`}
                >
                  Clear All Failed Payments
                </button>
                <button
                  type="button"
                  className={`${styles["admin-btn"]} ${styles["admin-btn-danger"]}`}
                >
                  Reset All User Credits
                </button>
              </div>
              <p className={styles["danger-note"]}>
                These actions are irreversible. Use with extreme caution.
              </p>
            </fieldset>
          </form>
        </section>
      )}
    </div>
  );
}

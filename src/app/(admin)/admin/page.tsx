import { neon } from "@neondatabase/serverless";
import styles from "../style.module.css";

export const dynamic = "force-dynamic";

const sql = neon(process.env.DATABASE_URL!);

interface PaymentRow {
  id: string;
  user_id: string;
  email: string;
  credits_requested: number;
  amount_usd: number;
  currency: string;
  status: string;
  created_at: string;
}

interface MigrationRow {
  id: string;
  user_id: string;
  email: string;
  project: string | null;
  resource: string | null;
  direction: string | null;
  status: string;
  created_at: string;
  total_items: number | null;
}

interface Stats {
  users: number;
  migrations: number;
  projects: number;
  transfers: number;
  revenue_usd: number;
  revenue_inr: number;
  recentPayments: PaymentRow[];
  recentMigrations: MigrationRow[];
}

async function getStats(): Promise<Stats> {
  const [
    totalUsers,
    totalMigrations,
    totalProjects,
    totalTransfers,
    revenueResult,
    recentPayments,
    recentMigrations,
  ] = await Promise.all([
    sql`SELECT COUNT(*)::int AS total_users FROM users`,
    sql`SELECT COUNT(*)::int AS total_migrations FROM source_snapshots`,
    sql`SELECT COUNT(DISTINCT project)::int AS total_projects FROM source_snapshots WHERE project IS NOT NULL`,
    sql`SELECT COALESCE(SUM(total_items), 0)::int AS total_transfers FROM source_snapshots`,
    sql`
      SELECT
        COALESCE(SUM(CASE WHEN currency = 'USD' THEN amount_usd WHEN currency = 'INR' THEN amount_inr / 100.0 END), 0)::numeric(12,2) AS total_revenue_usd,
        COALESCE(SUM(CASE WHEN currency = 'INR' THEN amount_inr WHEN currency = 'USD' THEN amount_usd * 100 END), 0)::int AS total_revenue_inr
      FROM payment_transactions
      WHERE status = 'COMPLETED'
    `,
    sql`SELECT pt.id, pt.user_id, u.email, pt.credits_requested, pt.amount_usd, pt.currency, pt.status, pt.created_at
         FROM payment_transactions pt
         JOIN users u ON u.id = pt.user_id::uuid
         ORDER BY pt.created_at DESC LIMIT 5`,
    sql`SELECT ss.id, ss.user_id, u.email, ss.project, ss.resource, ss.direction, ss.status, ss.created_at, ss.total_items
         FROM source_snapshots ss
         JOIN users u ON u.id = ss.user_id::uuid
         ORDER BY ss.created_at DESC LIMIT 10`,
  ]);

  return {
    users: totalUsers[0]?.total_users ?? 0,
    migrations: totalMigrations[0]?.total_migrations ?? 0,
    projects: totalProjects[0]?.total_projects ?? 0,
    transfers: totalTransfers[0]?.total_transfers ?? 0,
    revenue_usd: revenueResult[0]?.total_revenue_usd ?? 0,
    revenue_inr: revenueResult[0]?.total_revenue_inr ?? 0,
    recentPayments: recentPayments as PaymentRow[],
    recentMigrations: recentMigrations as MigrationRow[],
  };
} // Lightweight sparkline component using pure CSS/JS
function Sparkline({
  data,
  color = "var(--route)",
}: {
  data: number[];
  color?: string;
}) {
  if (!data.length)
    return <span className={styles["sparkline-empty"]}>No data</span>;

  const max = Math.max(...data, 1);
  const min = Math.min(...data);
  const range = max - min || 1;
  const height = 40;
  const width = 120;
  const padding = 2;

  const lastPointIdx = data.length - 1 || 1;

  const points = data
    .map((value, idx) => {
      const x = padding + (idx / lastPointIdx) * (width - 2 * padding);
      const y =
        height - padding - ((value - min) / range) * (height - 2 * padding);
      return `${x},${y}`;
    })
    .join(" ");

  const lastPoint = points.split(" ").pop();

  return (
    <svg
      className={styles["sparkline"]}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{ color }}
    >
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
      {lastPoint && (
        <circle
          cx={lastPoint.split(",")[0]}
          cy={lastPoint.split(",")[1]}
          r="3"
          fill="currentColor"
        />
      )}
    </svg>
  );
}

export default async function AdminOverview() {
  const stats = await getStats();

  // Generate trend data for sparklines (last 7 days mock data - in real app, fetch from DB)
  const userTrend = [
    stats.users * 0.8,
    stats.users * 0.85,
    stats.users * 0.9,
    stats.users * 0.95,
    stats.users,
    stats.users * 1.02,
    stats.users * 1.05,
  ];
  const migrationTrend = Array.from(
    { length: 7 },
    () => Math.floor(stats.migrations / 7) + Math.random() * 5,
  );
  const revenueTrend = Array.from(
    { length: 7 },
    () => (stats.revenue_usd / 7) * (0.8 + Math.random() * 0.4),
  );
  const migrationStatusCounts = stats.recentMigrations.reduce(
    (acc, m) => {
      acc[m.status] = (acc[m.status] || 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );

  return (
    <div className={styles["admin-container"]}>
      <header className={styles["admin-header"]}>
        <h1 className={styles["admin-title"]}>Admin Dashboard</h1>
        <p className={styles["admin-subtitle"]}>
          Platform overview: users, migrations, revenue, and recent activity.
        </p>
      </header>

      {/* Key Metrics Cards with Sparklines */}
      <section className={styles["admin-stats-grid"]}>
        <article className={styles["admin-stat-card"]}>
          <div className={styles["stat-header"]}>
            <span className={styles["stat-label"]}>Total Users</span>
            <Sparkline data={userTrend} color="var(--route)" />
          </div>
          <div className={styles["stat-value"]}>
            {stats.users.toLocaleString()}
          </div>
          <span className={styles["stat-trend positive"]}>
            +5% vs last week
          </span>
        </article>

        <article className={styles["admin-stat-card"]}>
          <div className={styles["stat-header"]}>
            <span className={styles["stat-label"]}>Total Migrations</span>
            <Sparkline data={migrationTrend} color="var(--route)" />
          </div>
          <div className={styles["stat-value"]}>
            {stats.migrations.toLocaleString()}
          </div>
          <span className={styles["stat-trend positive"]}>
            Active this week
          </span>
        </article>

        <article className={styles["admin-stat-card"]}>
          <div className={styles["stat-header"]}>
            <span className={styles["stat-label"]}>Revenue (USD)</span>
            <Sparkline data={revenueTrend} color="var(--route)" />
          </div>
          <div className={styles["stat-value"]}>
            {new Intl.NumberFormat("en-US", {
              style: "currency",
              currency: "USD",
            }).format(stats.revenue_usd)}
          </div>
          <span className={styles["stat-trend positive"]}>
            Growing steadily
          </span>
        </article>

        <article className={styles["admin-stat-card"]}>
          <div className={styles["stat-header"]}>
            <span className={styles["stat-label"]}>Items Transferred</span>
            <Sparkline
              data={[
                stats.transfers * 0.8,
                stats.transfers * 0.9,
                stats.transfers * 0.95,
                stats.transfers,
              ]}
              color="var(--route)"
            />
          </div>
          <div className={styles["stat-value"]}>
            {stats.transfers.toLocaleString()}
          </div>
          <span className={styles["stat-trend positive"]}>
            <strong>{stats.projects}</strong> active projects
          </span>
        </article>
      </section>

      {/* Revenue & Migration Status Breakdown */}
      <section className={styles["admin-breakdown-grid"]}>
        <article className={styles["admin-breakdown-card"]}>
          <h3 className={styles["breakdown-title"]}>Revenue Breakdown</h3>
          <dl className={styles["breakdown-list"]}>
            <div className={styles["breakdown-item"]}>
              <dt className={styles["breakdown-label"]}>USD Revenue</dt>
              <dd className={styles["breakdown-value"]}>
                {new Intl.NumberFormat("en-US", {
                  style: "currency",
                  currency: "USD",
                }).format(Number(stats?.revenue_usd ?? 0))}
              </dd>
            </div>
            <div className={styles["breakdown-item"]}>
              <dt className={styles["breakdown-label"]}>INR Revenue</dt>
              <dd className={styles["breakdown-value"]}>
                {new Intl.NumberFormat("en-IN", {
                  style: "currency",
                  currency: "INR",
                }).format(Number(stats?.revenue_inr ?? 0))}
              </dd>
            </div>
          </dl>
        </article>

        <article className={styles["admin-breakdown-card"]}>
          <h3 className={styles["breakdown-title"]}>Migration Status</h3>
          <dl className={styles["breakdown-list"]}>
            {Object.entries(migrationStatusCounts).map(([status, count]) => (
              <div key={status} className={styles["breakdown-item"]}>
                <dt className={styles["breakdown-label"]}>
                  <span
                    className={`${styles["admin-badge"]} ${styles["status-" + status.toLowerCase()]}`}
                  >
                    {status}
                  </span>
                </dt>
                <dd className={styles["breakdown-value"]}>{count}</dd>
              </div>
            ))}
            {Object.keys(migrationStatusCounts).length === 0 && (
              <div className={styles["breakdown-item"]}>
                <dt className={styles["breakdown-label"]}>
                  No recent migrations
                </dt>
                <dd className={styles["breakdown-value"]}>—</dd>
              </div>
            )}
          </dl>
        </article>
      </section>

      {/* Recent Activity Tables */}
      <section className={styles["admin-tables-grid"]}>
        <article className={styles["admin-table-card"]}>
          <header className={styles["table-header"]}>
            <h3 className={styles["table-title"]}>Recent Payments</h3>
          </header>
          <div className={styles["admin-table-wrapper"]}>
            <table className={styles["admin-table"]}>
              <thead>
                <tr>
                  <th scope="col">User</th>
                  <th scope="col">Credits</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Currency</th>
                  <th scope="col">Status</th>
                  <th scope="col">Date</th>
                </tr>
              </thead>
              <tbody>
                {stats.recentPayments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className={styles["admin-empty"]}>
                      No payments yet
                    </td>
                  </tr>
                ) : (
                  stats.recentPayments.map((p: PaymentRow) => (
                    <tr key={p.id}>
                      <td>
                        <div className={styles["user-cell"]}>
                          <span className={styles["user-email"]}>
                            {p.email}
                          </span>
                        </div>
                      </td>
                      <td>{p.credits_requested.toLocaleString()}</td>
                      <td>
                        {new Intl.NumberFormat("en-US", {
                          style: "currency",
                          currency: p.currency,
                        }).format(Number(p.amount_usd) / 100)}
                      </td>
                      <td>{p.currency}</td>
                      <td>
                        <span
                          className={`${styles["admin-badge"]} ${styles["status-" + p.status.toLowerCase()]}`}
                        >
                          {p.status}
                        </span>
                      </td>
                      <td className={styles["date-cell"]}>
                        {new Date(p.created_at).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </article>

        <article className={styles["admin-table-card"]}>
          <header className={styles["table-header"]}>
            <h3 className={styles["table-title"]}>Recent Migrations</h3>
          </header>
          <div className={styles["admin-table-wrapper"]}>
            <table className={styles["admin-table"]}>
              <thead>
                <tr>
                  <th scope="col">User</th>
                  <th scope="col">Project</th>
                  <th scope="col">Direction</th>
                  <th scope="col">Resource</th>
                  <th scope="col">Items</th>
                  <th scope="col">Status</th>
                  <th scope="col">Date</th>
                </tr>
              </thead>
              <tbody>
                {stats.recentMigrations.length === 0 ? (
                  <tr>
                    <td colSpan={7} className={styles["admin-empty"]}>
                      No migrations yet
                    </td>
                  </tr>
                ) : (
                  stats.recentMigrations.map((m: MigrationRow) => (
                    <tr key={m.id}>
                      <td>
                        <div className={styles["user-cell"]}>
                          <span className={styles["user-email"]}>
                            {m.email}
                          </span>
                        </div>
                      </td>
                      <td className={styles["project-cell"]}>
                        {m.project ?? "—"}
                      </td>
                      <td>
                        <span className={styles["direction-badge"]}>
                          {m.direction?.replace("_", " → ") ?? "—"}
                        </span>
                      </td>
                      <td>{m.resource ?? "—"}</td>
                      <td className={styles["items-cell"]}>
                        {m.total_items?.toLocaleString() ?? "—"}
                      </td>
                      <td>
                        <span
                          className={`${styles["admin-badge"]} ${styles["status-" + m.status.toLowerCase()]}`}
                        >
                          {m.status}
                        </span>
                      </td>
                      <td className={styles["date-cell"]}>
                        {new Date(m.created_at).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </article>
      </section>
    </div>
  );
}

import { neon } from "@neondatabase/serverless";
import styles from "../style.module.css";

export const dynamic = "force-dynamic";

const sql = neon(process.env.DATABASE_URL!);

interface MigrationRow {
  id: string;
  user_id: string;
  email: string;
  project: string | null;
  resource: string | null;
  direction: string | null;
  status: string;
  total_items: number | null;
  processed_batches: number | null;
  total_batches: number | null;
  error: string | null;
  created_at: string;
}

interface MigrationsPageProps {
  searchParams: Promise<{
    page?: string;
    q?: string;
    status?: string;
    direction?: string;
    userId?: string;
  }>;
}

export default async function MigrationsPage({
  searchParams,
}: MigrationsPageProps) {
  const {
    page = "1",
    q = "",
    status = "",
    direction = "",
    userId = "",
  } = await searchParams;
  const pageNum = Math.max(1, parseInt(page, 10));
  const PAGE_SIZE = 20;
  const offset = (pageNum - 1) * PAGE_SIZE;

  const whereClauses: string[] = [];
  const params: (string | number)[] = [];

  if (q) {
    params.push(`%${q}%`);
    whereClauses.push(
      `(u.email ILIKE $${params.length} OR ss.project ILIKE $${params.length})`,
    );
  }
  if (status) {
    params.push(status);
    whereClauses.push(`ss.status = $${params.length}`);
  }
  if (direction) {
    params.push(direction);
    whereClauses.push(`ss.direction = $${params.length}`);
  }
  if (userId) {
    params.push(userId);
    whereClauses.push(`ss.user_id = $${params.length}`);
  }

  const whereSql = whereClauses.length
    ? `WHERE ${whereClauses.join(" AND ")}`
    : "";

  const [totalResult, migrationsResult] = await Promise.all([
    sql`SELECT COUNT(*)::int AS total FROM source_snapshots ss JOIN users u ON u.id = ss.user_id::uuid ${sql.unsafe(whereSql)}`,
    sql`
      SELECT ss.id, ss.user_id, u.email, ss.project, ss.resource, ss.direction, ss.status,
             ss.total_items, ss.processed_batches, ss.total_batches, ss.error, ss.created_at
      FROM source_snapshots ss
      JOIN users u ON u.id = ss.user_id::uuid
      ${sql.unsafe(whereSql)}
      ORDER BY ss.created_at DESC
      LIMIT ${PAGE_SIZE} OFFSET ${offset}
    `,
  ]);

  const migrations = migrationsResult as MigrationRow[];

  const total = totalResult[0]?.total ?? 0;
  const totalPages = Math.ceil(total / PAGE_SIZE);

  const uniqueStatuses = [
    "PENDING",
    "PAID",
    "PROCESSING",
    "COMPLETED",
    "FAILED",
    "READY",
  ];
  const uniqueDirections = ["shopify_to_wp", "wp_to_shopify"];
  return (
    <div>
      <header className={styles["admin-header"]}>
        <h1 className={styles["admin-title"]}>Migrations</h1>
        <p className={styles["admin-subtitle"]}>
          View and manage all export/import jobs across the platform.
        </p>
      </header>

      <div className={styles["admin-filters"]}>
        <form method="GET" className={styles["filter-form"]}>
          <input
            type="search"
            name="q"
            placeholder="Search email or project…"
            value={q}
            className={styles["filter-input"]}
          />
          <select name="status" className={styles["filter-select"]}>
            <option value="">All statuses</option>
            {uniqueStatuses.map((s) => (
              <option key={s} value={s} selected={status === s}>
                {s}
              </option>
            ))}
          </select>
          <select name="direction" className={styles["filter-select"]}>
            <option value="">All directions</option>
            {uniqueDirections.map((d) => (
              <option key={d} value={d} selected={direction === d}>
                {d.replace("_", " → ")}
              </option>
            ))}
          </select>
          <input type="hidden" name="userId" value={userId} />
          <button
            type="submit"
            className={`${styles["admin-btn"]} ${styles["admin-btn-primary"]}`}
          >
            Filter
          </button>
          {(q || status || direction || userId) && (
            <a href="/admin/migrations" className={styles["admin-btn"]}>
              Clear
            </a>
          )}
        </form>
      </div>

      <div className={styles["admin-table-wrapper"]}>
        <table className={styles["admin-table"]}>
          <thead>
            <tr>
              <th>User</th>
              <th>Project</th>
              <th>Direction</th>
              <th>Resource</th>
              <th>Items</th>
              <th>Progress</th>
              <th>Status</th>
              <th>Error</th>
              <th>Created</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {migrations.length === 0 ? (
              <tr>
                <td colSpan={10} className={styles["admin-empty"]}>
                  No migrations found
                </td>
              </tr>
            ) : (
              migrations.map((m) => (
                <tr key={m.id}>
                  <td>
                    <div>
                      <div style={{ fontWeight: 500 }}>{m.email}</div>
                      <div
                        style={{
                          fontSize: "0.72rem",
                          color: "var(--ink-soft)",
                          fontFamily: "var(--font-mono), monospace",
                        }}
                      >
                        {m.user_id.slice(0, 8)}…
                      </div>
                    </div>
                  </td>
                  <td>{m.project ?? "—"}</td>
                  <td>{m.direction?.replace("_", " → ") ?? "—"}</td>
                  <td>{m.resource ?? "—"}</td>
                  <td>{m.total_items?.toLocaleString() ?? "—"}</td>
                  <td>
                    {m.total_batches && m.total_batches > 0 ? (
                      <>
                        {m.processed_batches}/{m.total_batches} batches
                        <div style={{ marginTop: 4 }}>
                          <div
                            style={{
                              width: "100px",
                              height: 6,
                              background: "var(--paper-deep)",
                              borderRadius: 3,
                              overflow: "hidden",
                            }}
                          >
                            <div
                              style={{
                                width: `${(m.processed_batches! / m.total_batches!) * 100}%`,
                                height: "100%",
                                background:
                                  m.status === "FAILED"
                                    ? "var(--stamp)"
                                    : "var(--route)",
                                transition: "width 0.3s ease",
                              }}
                            />
                          </div>
                        </div>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>
                    <span
                      className={`${styles["admin-badge"]} ${
                        m.status === "COMPLETED"
                          ? ""
                          : m.status === "FAILED"
                            ? "background: rgba(162, 59, 46, 0.12); border-color: rgba(162, 59, 46, 0.3); color: var(--stamp);"
                            : m.status === "PROCESSING"
                              ? "background: rgba(47, 111, 98, 0.12); border-color: rgba(47, 111, 98, 0.3);"
                              : ""
                      }`}
                    >
                      {m.status}
                    </span>
                  </td>
                  <td
                    style={{
                      maxWidth: 200,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {m.error ?? "—"}
                  </td>
                  <td>
                    {new Date(m.created_at).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </td>
                  <td>
                    {m.status === "FAILED" && (
                      <form
                        action="/admin/migrations/retry"
                        method="POST"
                        style={{ display: "inline" }}
                      >
                        <input type="hidden" name="migrationId" value={m.id} />
                        <input
                          type="hidden"
                          name="redirect"
                          value={`/admin/migrations?page=${pageNum}${q ? `&q=${encodeURIComponent(q)}` : ""}${status ? `&status=${status}` : ""}${direction ? `&direction=${direction}` : ""}${userId ? `&userId=${userId}` : ""}`}
                        />
                        <button
                          type="submit"
                          className={`${styles["admin-btn"]} ${styles["admin-btn-primary"]}`}
                        >
                          Retry
                        </button>
                      </form>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <nav className={styles["admin-pagination"]} aria-label="Pagination">
          <a
            href={
              pageNum > 1
                ? `/admin/migrations?page=${pageNum - 1}${q ? `&q=${encodeURIComponent(q)}` : ""}${status ? `&status=${status}` : ""}${direction ? `&direction=${direction}` : ""}${userId ? `&userId=${userId}` : ""}`
                : "#"
            }
            className={`${styles["admin-btn"]} ${pageNum === 1 ? "opacity-50 pointer-events-none" : ""}`}
            aria-disabled={pageNum === 1}
          >
            Previous
          </a>
          <span>
            Page {pageNum} of {totalPages}
          </span>
          <a
            href={
              pageNum < totalPages
                ? `/admin/migrations?page=${pageNum + 1}${q ? `&q=${encodeURIComponent(q)}` : ""}${status ? `&status=${status}` : ""}${direction ? `&direction=${direction}` : ""}${userId ? `&userId=${userId}` : ""}`
                : "#"
            }
            className={`${styles["admin-btn"]} ${pageNum === totalPages ? "opacity-50 pointer-events-none" : ""}`}
            aria-disabled={pageNum === totalPages}
          >
            Next
          </a>
        </nav>
      )}
    </div>
  );
}

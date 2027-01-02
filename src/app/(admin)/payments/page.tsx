import { neon } from "@neondatabase/serverless";
import styles from "../style.module.css";

export const dynamic = "force-dynamic";

const sql = neon(process.env.DATABASE_URL!);

interface PaymentRow {
  id: string;
  user_id: string;
  email: string;
  payment_method: string;
  payment_provider: string;
  credits_requested: number;
  amount_usd: number;
  amount_inr: number;
  currency: string;
  unit_price_usd: number;
  unit_price_inr: number;
  status: string;
  created_at: string;
  completed_at: string | null;
  coupon_code: string | null;
  is_free: boolean;
}

interface PaymentsPageProps {
  searchParams: Promise<{
    page?: string;
    q?: string;
    status?: string;
    currency?: string;
    userId?: string;
  }>;
}

export default async function PaymentsPage({
  searchParams,
}: PaymentsPageProps) {
  const {
    page = "1",
    q = "",
    status = "",
    currency = "",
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
      `(u.email ILIKE $${params.length} OR pt.id::text ILIKE $${params.length})`,
    );
  }
  if (status) {
    params.push(status);
    whereClauses.push(`pt.status = $${params.length}`);
  }
  if (currency) {
    params.push(currency);
    whereClauses.push(`pt.currency = $${params.length}`);
  }
  if (userId) {
    params.push(userId);
    whereClauses.push(`pt.user_id = $${params.length}`);
  }

  const whereSql = whereClauses.length
    ? `WHERE ${whereClauses.join(" AND ")}`
    : "";

  const [totalResult, paymentsResult, statsResult] = await Promise.all([
    sql`SELECT COUNT(*)::int AS total FROM payment_transactions pt JOIN users u ON u.id = pt.user_id::uuid ${sql.unsafe(whereSql)}`,
    sql`
      SELECT pt.id, pt.user_id, u.email, pt.payment_method, pt.payment_provider,
             pt.credits_requested, pt.amount_usd, pt.amount_inr, pt.currency,
             pt.unit_price_usd, pt.unit_price_inr, pt.status, pt.created_at,
             pt.completed_at, pt.coupon_code, pt.is_free
      FROM payment_transactions pt
      JOIN users u ON u.id = pt.user_id::uuid
      ${sql.unsafe(whereSql)}
      ORDER BY pt.created_at DESC
      LIMIT ${PAGE_SIZE} OFFSET ${offset}
    `,
    sql`
      SELECT
        COUNT(*)::int AS total_payments,
        COALESCE(SUM(CASE WHEN currency = 'USD' THEN amount_usd WHEN currency = 'INR' THEN amount_inr / 100.0 END), 0)::numeric(12,2) AS total_revenue_usd,
        COALESCE(SUM(CASE WHEN currency = 'INR' THEN amount_inr WHEN currency = 'USD' THEN amount_usd * 100 END), 0)::int AS total_revenue_inr,
        COALESCE(SUM(credits_requested), 0)::int AS total_credits_sold,
        COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END), 0)::int AS completed_count,
        COALESCE(SUM(CASE WHEN status = 'FAILED' THEN 1 ELSE 0 END), 0)::int AS failed_count,
        COALESCE(SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END), 0)::int AS pending_count
      FROM payment_transactions
      ${sql.unsafe(whereSql)}
    `,
  ]);

  const total = totalResult[0]?.total ?? 0;
  const totalPages = Math.ceil(total / PAGE_SIZE);
  const stats = statsResult[0];
  const payments = paymentsResult as PaymentRow[];

  const uniqueStatuses = ["PENDING", "COMPLETED", "FAILED", "REFUNDED"];
  const uniqueCurrencies = ["USD", "INR"];
  return (
    <div>
      <header className={styles["admin-header"]}>
        <h1 className={styles["admin-title"]}>Payments</h1>
        <p className={styles["admin-subtitle"]}>
          Credit purchases, revenue tracking, and payment status management.
        </p>
      </header>

      <section className={styles["admin-stats"]}>
        <div className={styles["admin-stat-card"]}>
          <div className={styles["admin-stat-label"]}>Total Revenue (USD)</div>
          <div className={styles["admin-stat-value"]}>
            {new Intl.NumberFormat("en-US", {
              style: "currency",
              currency: "USD",
            }).format(Number(stats?.total_revenue_usd ?? 0))}
          </div>
        </div>
        <div className={styles["admin-stat-card"]}>
          <div className={styles["admin-stat-label"]}>Total Revenue (INR)</div>
          <div className={styles["admin-stat-value"]}>
            {new Intl.NumberFormat("en-IN", {
              style: "currency",
              currency: "INR",
            }).format(Number(stats?.total_revenue_inr ?? 0))}
          </div>
        </div>
        <div className={styles["admin-stat-card"]}>
          <div className={styles["admin-stat-label"]}>Credits Sold</div>
          <div className={styles["admin-stat-value"]}>
            {Number(stats?.total_credits_sold ?? 0).toLocaleString()}
          </div>
        </div>
        <div className={styles["admin-stat-card"]}>
          <div className={styles["admin-stat-label"]}>Payments</div>
          <div className={styles["admin-stat-value"]}>
            {stats?.total_payments?.toLocaleString() ?? "0"} total
            <span
              style={{
                fontSize: "0.72rem",
                color: "var(--ink-soft)",
                marginLeft: 8,
              }}
            >
              {stats?.completed_count} ✓ · {stats?.pending_count} ⏳ ·{" "}
              {stats?.failed_count} ✗
            </span>
          </div>
        </div>
      </section>

      <div className={styles["admin-filters"]}>
        <form method="GET" className={styles["filter-form"]}>
          <input
            type="search"
            name="q"
            placeholder="Search email or transaction ID…"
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
          <select name="currency" className={styles["filter-select"]}>
            <option value="">All currencies</option>
            {uniqueCurrencies.map((c) => (
              <option key={c} value={c} selected={currency === c}>
                {c}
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
          {(q || status || currency || userId) && (
            <a href="/admin/payments" className={styles["admin-btn"]}>
              Clear
            </a>
          )}
        </form>
      </div>

      <div className={styles["admin-table-wrapper"]}>
        <table className={styles["admin-table"]}>
          <thead>
            <tr>
              <th>Transaction</th>
              <th>User</th>
              <th>Credits</th>
              <th>Amount</th>
              <th>Currency</th>
              <th>Method</th>
              <th>Status</th>
              <th>Coupon</th>
              <th>Date</th>
            </tr>
          </thead>
          <tbody>
            {payments.length === 0 ? (
              <tr>
                <td colSpan={9} className={styles["admin-empty"]}>
                  No payments found
                </td>
              </tr>
            ) : (
              payments.map((p) => (
                <tr key={p.id}>
                  <td>
                    <div
                      style={{
                        fontFamily: "var(--font-mono), monospace",
                        fontSize: "0.72rem",
                      }}
                    >
                      {p.id.slice(0, 12)}…
                    </div>
                  </td>
                  <td>
                    <div>{p.email}</div>
                    <div
                      style={{
                        fontSize: "0.72rem",
                        color: "var(--ink-soft)",
                        fontFamily: "var(--font-mono), monospace",
                      }}
                    >
                      {p.user_id.slice(0, 8)}…
                    </div>
                  </td>
                  <td>{p.credits_requested.toLocaleString()}</td>
                  <td>
                    {p.currency === "USD"
                      ? new Intl.NumberFormat("en-US", {
                          style: "currency",
                          currency: "USD",
                        }).format(Number(p.amount_usd) / 100)
                      : new Intl.NumberFormat("en-IN", {
                          style: "currency",
                          currency: "INR",
                        }).format(Number(p.amount_inr) / 100)}
                  </td>
                  <td>{p.currency}</td>
                  <td>
                    {p.payment_method} / {p.payment_provider}
                  </td>
                  <td>
                    <span
                      className={`${styles["admin-badge"]} ${
                        p.status === "COMPLETED"
                          ? ""
                          : p.status === "FAILED"
                            ? "background: rgba(162, 59, 46, 0.12); border-color: rgba(162, 59, 46, 0.3); color: var(--stamp);"
                            : p.status === "PENDING"
                              ? "background: rgba(47, 111, 98, 0.12); border-color: rgba(47, 111, 98, 0.3);"
                              : ""
                      }`}
                    >
                      {p.status}
                    </span>
                  </td>
                  <td>{p.coupon_code ?? (p.is_free ? "FREE" : "—")}</td>
                  <td>
                    {new Date(p.created_at).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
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
                ? `/admin/payments?page=${pageNum - 1}${q ? `&q=${encodeURIComponent(q)}` : ""}${status ? `&status=${status}` : ""}${currency ? `&currency=${currency}` : ""}${userId ? `&userId=${userId}` : ""}`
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
                ? `/admin/payments?page=${pageNum + 1}${q ? `&q=${encodeURIComponent(q)}` : ""}${status ? `&status=${status}` : ""}${currency ? `&currency=${currency}` : ""}${userId ? `&userId=${userId}` : ""}`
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

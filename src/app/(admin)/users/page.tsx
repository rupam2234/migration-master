import { neon } from "@neondatabase/serverless";
import styles from "../style.module.css";

export const dynamic = "force-dynamic";

const sql = neon(process.env.DATABASE_URL!);

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: "user" | "admin";
  total_migrations: number;
  country_code: string | null;
  is_indian: boolean;
}

interface UsersPageProps {
  searchParams: Promise<{ page?: string; q?: string; role?: string }>;
}

export default async function UsersPage({ searchParams }: UsersPageProps) {
  const { page = "1", q = "", role = "" } = await searchParams;
  const pageNum = Math.max(1, parseInt(page, 10));
  const PAGE_SIZE = 20;
  const offset = (pageNum - 1) * PAGE_SIZE;

  const whereClauses: string[] = [];
  const params: (string | number)[] = [];

  if (q) {
    params.push(`%${q}%`);
    whereClauses.push(
      `(name ILIKE $${params.length} OR email ILIKE $${params.length})`,
    );
  }
  if (role && role !== "all") {
    params.push(role);
    whereClauses.push(`role = $${params.length}`);
  }

  const whereSql = whereClauses.length
    ? `WHERE ${whereClauses.join(" AND ")}`
    : "";

  const [totalResult, usersResult] = await Promise.all([
    sql`SELECT COUNT(*)::int AS total FROM users ${sql.unsafe(whereSql)}`,
    sql`
      SELECT id, name, email, role, total_migrations, country_code, is_indian
      FROM users
      ${sql.unsafe(whereSql)}
      ORDER BY id DESC
      LIMIT ${PAGE_SIZE} OFFSET ${offset}
    `,
  ]);

  const users = usersResult as UserRow[];

  const total = totalResult[0]?.total ?? 0;
  const totalPages = Math.ceil(total / PAGE_SIZE);
  return (
    <div>
      <header className={styles["admin-header"]}>
        <h1 className={styles["admin-title"]}>Users</h1>
        <p className={styles["admin-subtitle"]}>
          Manage platform users, roles, and activity.
        </p>
      </header>

      <div className={styles["admin-filters"]}>
        <form method="GET" className={styles["filter-form"]}>
          <input
            type="search"
            name="q"
            placeholder="Search name or email…"
            value={q}
            className={styles["filter-input"]}
          />
          <select name="role" className={styles["filter-select"]}>
            <option value="all">All roles</option>
            <option value="user" selected={role === "user"}>
              User
            </option>
            <option value="admin" selected={role === "admin"}>
              Admin
            </option>
          </select>
          <button
            type="submit"
            className={`${styles["admin-btn"]} ${styles["admin-btn-primary"]}`}
          >
            Filter
          </button>
          {(q || role) && (
            <a href="/admin/users" className={styles["admin-btn"]}>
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
              <th>Role</th>
              <th>Migrations</th>
              <th>Country</th>
              <th>Joined</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.length === 0 ? (
              <tr>
                <td colSpan={6} className={styles["admin-empty"]}>
                  No users found
                </td>
              </tr>
            ) : (
              users.map((u: UserRow) => (
                <tr key={u.id}>
                  <td>
                    <div>
                      <div style={{ fontWeight: 500 }}>{u.name}</div>
                      <div
                        style={{
                          fontSize: "0.82rem",
                          color: "var(--ink-soft)",
                        }}
                      >
                        {u.email}
                      </div>
                    </div>
                  </td>
                  <td>
                    <span
                      className={
                        u.role === "admin"
                          ? `${styles["admin-badge"]} ${styles["admin-badge-admin"]}`
                          : `${styles["admin-badge"]} ${styles["admin-badge-user"]}`
                      }
                    >
                      {u.role}
                    </span>
                  </td>
                  <td>{u.total_migrations.toLocaleString()}</td>
                  <td>{u.country_code ?? "—"}</td>
                  <td>—</td>
                  <td>
                    <form
                      action="/admin/users/toggle-role"
                      method="POST"
                      style={{ display: "inline" }}
                    >
                      <input type="hidden" name="userId" value={u.id} />
                      <input type="hidden" name="currentRole" value={u.role} />
                      <input
                        type="hidden"
                        name="redirect"
                        value={
                          "/admin/users?page=" +
                          pageNum +
                          (q ? `&q=${encodeURIComponent(q)}` : "") +
                          (role ? `&role=${role}` : "")
                        }
                      />
                      <button
                        type="submit"
                        className={`${styles["admin-btn"]} ${u.role === "admin" ? "" : styles["admin-btn-primary"]}`}
                      >
                        {u.role === "admin" ? "Demote" : "Promote"}
                      </button>
                    </form>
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
                ? `/admin/users?page=${pageNum - 1}${q ? `&q=${encodeURIComponent(q)}` : ""}${role ? `&role=${role}` : ""}`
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
                ? `/admin/users?page=${pageNum + 1}${q ? `&q=${encodeURIComponent(q)}` : ""}${role ? `&role=${role}` : ""}`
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

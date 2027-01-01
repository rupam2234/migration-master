import { cookies } from "next/headers";
import { getRedisClient, pool } from ".";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
}

// In-memory cache for active sessions.
// Only valid for the current request context (no cross-request cache).
// This eliminates redundant Redis GET/SET on every request.
let cachedUser: SessionUser | null = null;

// redis based session return for user
//
// Session TTL is 60 minutes. Active requests extend the TTL.
// User data is cached in memory to avoid redundant Redis operations.
export async function getCurrentUser(): Promise<SessionUser | null> {
  // Return cached data for the current request
  if (cachedUser) {
    return cachedUser;
  }

  const sessionId = cookies().get("session")?.value;

  if (!sessionId) return null;

  const redisClient = await getRedisClient();
  const sessionData = await redisClient.get(`session:${sessionId}`);

  if (!sessionData) return null;

  const session = JSON.parse(sessionData);

  // New sessions carry the user object directly — zero DB roundtrip.
  if (session.name && session.email) {
    cachedUser = {
      id: session.userId,
      name: session.name,
      email: session.email,
    } as SessionUser;
  } else {
    // Legacy sessions (created before the user object was embedded) still
    // only hold userId — fall back to a DB lookup until they expire (60 min).
    const result = await pool.query(
      `SELECT id, name, email
           FROM users
           WHERE id = $1`,
      [session.userId],
    );
    cachedUser = (result[0] as SessionUser) ?? null;
  }

  // Slide the session TTL — best-effort, never breaks auth if Redis fails.
  try {
    await redisClient.set(`session:${sessionId}`, sessionData, { EX: 60 * 60 });
  } catch {
    // session is still valid for this request; expiry just won't slide
  }

  return cachedUser;
}

// Clear the cache when a new session is established
export function clearUserCache(): void {
  cachedUser = null;
}

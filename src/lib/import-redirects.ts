/**
 * The old site-relative path of a record, used to create a Shopify redirect.
 *
 * The SaaS owns the decision to redirect — it holds the merchant's "create
 * redirects" setting — and hands the connector the old path. The connector then
 * points that path at the page it actually created, because only the connector
 * knows the handle Shopify gave it: a handle that was already taken comes back
 * changed, so the one the SaaS sent is not necessarily the one that exists.
 */

const text = (value: unknown): string => String(value ?? "").trim();

/** The path a WordPress site serves its content under, e.g. "/blog". */
function sitePathPrefix(siteUrl: string): string {
  if (!siteUrl) return "";
  try {
    const path = new URL(siteUrl).pathname.replace(/\/+$/, "");
    return path === "/" ? "" : path;
  } catch {
    return "";
  }
}

/**
 * The path a record used to live at, relative to the site root.
 *
 * A WordPress install in a subdirectory serves its pages under that prefix, but
 * the prefix is not part of the public URL a redirect has to cover: the old site
 * answered on "/hello-world/", not on "/blog/hello-world/".
 *
 * The result has no trailing slash and never is the site root, because Shopify
 * cannot redirect the home page.
 */
export function sourcePathFor(
  payload: Record<string, unknown>,
  siteUrl: string,
): string {
  const url = text(payload.sourceUrl ?? payload.permalink ?? payload.link);
  if (!url) return "";
  let path = "";
  try {
    path = new URL(url).pathname;
  } catch {
    return "";
  }

  const prefix = sitePathPrefix(siteUrl);
  if (prefix && path.toLowerCase().startsWith(prefix.toLowerCase())) {
    // The prefix has to end on a path boundary: a site in "/blog" must not
    // swallow the "/blogging" of an unrelated path.
    const rest = path.slice(prefix.length);
    if (rest === "" || rest.startsWith("/")) path = rest;
  }

  path = path.replace(/\/+$/, "");
  if (!path) return "";
  return path.startsWith("/") ? path : `/${path}`;
}

import {
  fetchWordPressPluginPage,
  getWordPressSourceConnection,
} from "@/lib/wordpress-connector";
import {
  mapSourceUrls,
  summarizeUrlMappings,
  type SourceUrlRecord,
} from "@/lib/migration-foundation";
import { requireUser } from "@/lib";
import { unstable_cache } from "next/cache";
import { NextRequest, NextResponse } from "next/server";

const MAX_PAGES = 1000;
const PER_PAGE = 100;
const RESOURCES = new Set(["posts", "pages", "media", "categories"]);

export async function GET(req: NextRequest) {
  const projectName = req.headers.get("x-projectName");
  const resource = req.headers.get("resource") ?? "posts";
  const { user, error } = await requireUser();
  if (error) return error;
  if (!projectName)
    return NextResponse.json(
      { message: "projectName is required" },
      { status: 400 },
    );
  if (!RESOURCES.has(resource))
    return NextResponse.json(
      { message: "Unsupported resource" },
      { status: 400 },
    );

  const connection = await getWordPressSourceConnection({
    userId: user.id,
    projectName,
  });
  if (!connection)
    return NextResponse.json(
      { message: "Connected WordPress source not found" },
      { status: 404 },
    );

  const load = unstable_cache(
    async () => {
      const records: SourceUrlRecord[] = [];
      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const result = (await fetchWordPressPluginPage({
          connection,
          path: "url-inventory",
          params: { resource, page, per_page: PER_PAGE },
        })) as {
          items: SourceUrlRecord[];
          pagination: { total_pages?: number };
        };
        records.push(...result.items);
        if (
          page >= (result.pagination.total_pages ?? 1) ||
          result.items.length === 0
        )
          break;
      }
      const mappings = mapSourceUrls(records);
      return { records, mappings, summary: summarizeUrlMappings(mappings) };
    },
    ["wp-url-inventory", connection.id, resource],
    { revalidate: 60 * 60, tags: [`wp-url-inventory:${connection.id}`] },
  );

  try {
    return NextResponse.json(await load(), {
      headers: { "Cache-Control": "private, max-age=300" },
    });
  } catch (err) {
    return NextResponse.json(
      {
        message:
          err instanceof Error ? err.message : "Unable to load URL inventory",
      },
      { status: 502 },
    );
  }
}

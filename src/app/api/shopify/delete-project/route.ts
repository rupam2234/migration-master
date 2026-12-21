import { pool, requireUser } from "@/lib";
import { revalidateTag } from "next/cache";
import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const { user, error } = await requireUser();
  if (error) return error;

  try {
    const { shopDomain } = await req.json();

    if (!shopDomain) {
      return NextResponse.json(
        { message: "shopDomain is required" },
        { status: 400 },
      );
    }

    // Verify ownership. Shopify-to-WordPress projects use the legacy
    // shopify_connections table, while WordPress-to-Shopify projects use
    // migration_connections and may not have a legacy Shopify row at all.
    const legacyConnection = await pool.query(
      `SELECT id, shop_domain FROM shopify_connections WHERE shop_domain = $1 AND user_id = $2`,
      [shopDomain, user.id],
    );
    const reverseConnection = await pool.query(
      `SELECT id, destination_address
         FROM migration_connections
        WHERE project_name = $1
          AND user_id = $2
          AND source_platform = 'WordPress'
          AND destination_platform = 'Shopify'
        LIMIT 1`,
      [shopDomain, user.id],
    );

    if (
      (!legacyConnection || legacyConnection.length === 0) &&
      (!reverseConnection || reverseConnection.length === 0)
    ) {
      return NextResponse.json(
        { message: "Project connection not found or unauthorized" },
        { status: 404 },
      );
    }

    // Delete project data safely. Pipeline batches and parts cascade. Billing
    // ownership is retained after job cleanup by design (its job FK is set to
    // NULL), but deleting an entire project must also remove its ownership
    // records so re-created projects do not inherit old billing facts.
    await pool.query(
      `DELETE FROM exported_item_ownership WHERE project = $1 AND user_id = $2`,
      [shopDomain, user.id],
    );
    await pool.query(
      `DELETE FROM export_pipeline_jobs WHERE project = $1 AND user_id = $2`,
      [shopDomain, user.id],
    );

    if (legacyConnection?.length || reverseConnection?.length) {
      // Deleting a project must also delete its Shopify session, so the app
      // cannot keep working after the project is gone. This applies to the
      // outbound flow (legacy shopify_connections rows) and the reverse flow
      // (migration_connections rows) alike.
      await pool.query(`DELETE FROM shopify."Session" WHERE shop = $1`, [
        shopDomain,
      ]);
    }

    if (legacyConnection?.length) {
      await pool.query(
        `DELETE FROM shopify_connections WHERE shop_domain = $1 AND user_id = $2`,
        [shopDomain, user.id],
      );
    }

    if (reverseConnection?.length) {
      await pool.query(
        `DELETE FROM migration_connections WHERE id = $1 AND user_id = $2`,
        [reverseConnection[0].id, user.id],
      );
    }

    revalidateTag("user-projects");

    return NextResponse.json({
      success: true,
      message: `Project ${shopDomain} deleted successfully`,
    });
  } catch (error: any) {
    console.error("Error deleting project:", error);
    return NextResponse.json(
      { message: error?.message || "Failed to delete project" },
      { status: 500 },
    );
  }
}

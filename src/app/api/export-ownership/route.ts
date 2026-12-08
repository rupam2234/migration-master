import { requireUser } from "@/lib/api";
import { getUserCreditBalance } from "@/lib/payment-utils";
import { getOwnedItemIds, normalizeItemIds } from "@/lib/credit-ownership";

export async function POST(req: Request) {
  const { user, error } = await requireUser();
  if (error) return error;

  try {
    const body = await req.json();
    const project = String(body?.project ?? "").trim();
    const direction = body?.direction;
    const resource = String(body?.resource ?? "").trim();
    const itemIds: string[] = Array.isArray(body?.itemIds)
      ? body.itemIds.map((id: unknown) => String(id))
      : [];

    if (
      !project ||
      !itemIds.length ||
      (direction !== "shopify_to_wp" && direction !== "wp_to_shopify") ||
      !resource
    ) {
      return Response.json(
        { message: "We couldn’t check the selected records." },
        { status: 400 },
      );
    }

    // Counted from the same normalised ids that were priced, so "selected",
    // "owned" and "new" can never disagree.
    const uniqueIds = normalizeItemIds(itemIds);
    const owned = await getOwnedItemIds({
      userId: user.id,
      project,
      direction,
      resource,
      itemIds: uniqueIds,
    });
    const ownedCount = Array.from(owned).filter((id) =>
      uniqueIds.includes(id),
    ).length;
    const selectedCount = uniqueIds.length;
    const balance = await getUserCreditBalance(user.id);

    return Response.json({
      selectedCount,
      ownedCount,
      newCount: Math.max(0, selectedCount - ownedCount),
      balance,
    });
  } catch (err) {
    console.error("Ownership summary error:", err);
    return Response.json(
      { message: "We couldn’t check the selected records." },
      { status: 500 },
    );
  }
}

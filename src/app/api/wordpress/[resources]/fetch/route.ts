import {
  fetchAllPages,
  MMC_RESOURCES,
  pool,
  requireUser,
  WOO_RESOURCES,
  WordPressResource,
} from "@/lib";
import { NextRequest, NextResponse } from "next/server";

type MmcPagination = {
  page: number;
  per_page: number;
  total: number;
  total_pages?: number;
};
type MmcListResponse<T> = { items: T[]; pagination: MmcPagination };

const WOO_RESOURCE_SET = new Set([
  "products",
  "orders",
  "customers",
  "coupons",
]);

export async function GET(req: NextRequest) {
  const projectName = req.headers.get("x-projectName");
  const resource = req.headers.get("asset") as WordPressResource;
  const page = req.nextUrl.searchParams.get("page");
  const perPage = req.nextUrl.searchParams.get("per_page");

  const { user, error } = await requireUser();
  if (error) return error;

  if (!resource) {
    return NextResponse.json(
      { message: "Missing resource type" },
      { status: 400 },
    );
  }

  if (
    ![...MMC_RESOURCES, ...WOO_RESOURCES].includes(
      resource as WordPressResource,
    )
  ) {
    return NextResponse.json(
      { message: `Unsupported resource: ${resource}` },
      { status: 400 },
    );
  }

  if (!projectName) {
    return NextResponse.json(
      { message: "projectName is required" },
      { status: 400 },
    );
  }

  try {
    const rows = await pool.query(
      `
            SELECT source_credentials FROM migration_connections WHERE project_name = $1 AND user_id = $2 
                AND source_platform = 'WordPress' AND destination_platform = 'Shopify'
                LIMIT 1
            `,
      [projectName, user.id],
    );

    const row = rows?.[0];
    const siteUrl: string | undefined = row?.source_credentials?.siteUrl;
    const domain = siteUrl?.replace(/^https?:\/\//, "");
    const token = row?.source_credentials?.connectorToken;

    if (!domain || !token) {
      return NextResponse.json(
        { message: "No connected WordPress site found for this project" },
        { status: 404 },
      );
    }

    const ITEM_PER_PAGE = perPage ? parseInt(perPage, 10) : 50;
    const START_PAGE = page ? parseInt(page, 10) : 1;
    const MAX_PAGES = page ? 1 : 0;

    if (WOO_RESOURCE_SET.has(resource)) {
      const consumerKey = row?.source_credentials?.wooConsumerKey;
      const consumerSecret = row?.source_credentials?.wooConsumerSecret;

      if (!consumerKey || !consumerSecret) {
        return NextResponse.json(
          { message: "WooCommerce is not connected for this site yet" },
          { status: 409 },
        );
      }

      const assetResults = await fetchWooItems(
        resource,
        domain,
        ITEM_PER_PAGE,
        consumerKey,
        consumerSecret,
        START_PAGE,
        MAX_PAGES,
      );

      if (!assetResults) {
        return NextResponse.json(
          { message: "Failed to fetch assets from WooCommerce" },
          { status: 400 },
        );
      }

      return NextResponse.json(assetResults, { status: 200 });
    }

    const assetResults = await fetchItems(
      resource,
      domain,
      ITEM_PER_PAGE,
      token,
      START_PAGE,
      MAX_PAGES,
    );

    if (!assetResults) {
      return NextResponse.json(
        { message: "Failed to fetch assets from WordPress" },
        { status: 400 },
      );
    }

    return NextResponse.json(assetResults, { status: 200 });
  } catch (error: any) {
    return NextResponse.json(
      { message: error?.message || `Failed to fetch ${resource}` },
      { status: 502 },
    );
  }
}

async function fetchItems(
  resource: WordPressResource,
  domain: string,
  ITEM_PER_PAGE: number = 50,
  token: string,
  startPage: number = 1,
  maxPages: number = 0,
) {
  if (!resource || !domain) return null;

  const buildUrl = (page: number): string => {
    const base = `https://${domain}/wp-json`;
    switch (resource) {
      case "pages":
      case "posts":
      case "media":
        return `${base}/migration-master/v1/${resource}?page=${page}&per_page=${ITEM_PER_PAGE}`;
      case "categories":
        return `${base}/migration-master/v1/terms?taxonomy=category&page=${page}&per_page=${ITEM_PER_PAGE}`;
      default:
        throw new Error(`Unhandled resource: ${resource}`);
    }
  };

  try {
    const fetchPage = async (page: number) => {
      const res = await fetch(buildUrl(page), {
        headers: { "X-Migration-Master-Token": token },
      });

      if (!res.ok) {
        throw new Error(`Request failed: ${res.status} ${res.statusText}`);
      }

      const data: MmcListResponse<any> = await res.json();
      return {
        items: data.items,
        totalPages: data.pagination?.total_pages ?? 1,
      };
    };

    // When maxPages is 0, fetch all pages (backward compatible).
    // Otherwise fetch from startPage for at most maxPages pages.
    if (maxPages > 0) {
      const first = await fetchPage(startPage);
      return {
        items: first.items,
        pagination: {
          page: startPage,
          per_page: ITEM_PER_PAGE,
          total: first.items.length,
          total_pages: first.totalPages,
        },
      };
    }

    return await fetchAllPages<any>(fetchPage);
  } catch (error: any) {
    console.error(error.message);
    return null;
  }
}

async function fetchWooItems(
  resource: WordPressResource,
  domain: string,
  ITEM_PER_PAGE: number,
  consumerKey: string,
  consumerSecret: string,
  startPage: number = 1,
  maxPages: number = 0,
) {
  const basicAuth = Buffer.from(`${consumerKey}:${consumerSecret}`).toString(
    "base64",
  );

  try {
    const fetchPage = async (page: number) => {
      const url = `https://${domain}/wp-json/wc/v3/${resource}?page=${page}&per_page=${ITEM_PER_PAGE}`;
      const res = await fetch(url, {
        headers: { Authorization: `Basic ${basicAuth}` },
      });

      if (!res.ok) {
        throw new Error(`Request failed: ${res.status} ${res.statusText}`);
      }

      // Woo returns a bare array, not { items, pagination }
      const items = await res.json();
      return {
        items,
        totalPages: Number(res.headers.get("X-WP-TotalPages")) || 1,
      };
    };

    // When maxPages is 0, fetch all pages (backward compatible).
    // Otherwise fetch from startPage for at most maxPages pages.
    if (maxPages > 0) {
      const first = await fetchPage(startPage);
      return {
        items: first.items,
        pagination: {
          page: startPage,
          per_page: ITEM_PER_PAGE,
          total: first.items.length,
          total_pages: first.totalPages,
        },
      };
    }

    const allItems = await fetchAllPages<any>(fetchPage);

    // For products, fetch full variant data for each product that has variations
    if (resource === "products") {
      const basicAuth = Buffer.from(`${consumerKey}:${consumerSecret}`).toString("base64");
      for (const item of allItems) {
        const variationIds = item.variations ?? item.variants ?? [];
        if (Array.isArray(variationIds) && variationIds.length > 0) {
          const variantObjects: any[] = [];
          for (const variationId of variationIds) {
            try {
              const variantUrl = `https://${domain}/wp-json/wc/v3/products/${item.id}/variations/${variationId}`;
              const variantRes = await fetch(variantUrl, {
                headers: { Authorization: `Basic ${basicAuth}` },
              });
              if (variantRes.ok) {
                const variantData = await variantRes.json();
                variantObjects.push(variantData);
              }
            } catch {
              // Skip failed variant fetch
            }
          }
          // Replace variation IDs with full variant objects
          item.variations = variantObjects;
          item.variants = variantObjects;
        }
      }
    }

    return allItems;
  } catch (error: any) {
    console.error(error.message);
    return null;
  }
}

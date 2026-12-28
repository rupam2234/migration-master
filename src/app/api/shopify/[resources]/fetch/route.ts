import { createHash } from "crypto";
import {
  pool,
  refreshShopifyAccessToken,
  requireUser,
  ShopifyResources,
} from "@/lib";
import { unstable_cache } from "next/cache";
import type { ShopifyCoupon } from "@/lib/wxr_generator";
import { NextRequest, NextResponse } from "next/server";

const API_VERSION = "2026-01";
const PAGE_SIZE = 50;
const REVALIDATE_IN = 5 * 60;

const QUERY_MAP: Record<ShopifyResources, string> = {
  customers: `
      query GetCustomers($cursor: String) {
        customers(first: ${PAGE_SIZE}, after: $cursor) {
          pageInfo { hasNextPage endCursor }
          edges {
            node {
              id
              firstName
              lastName
              email
              phone
              createdAt
              updatedAt
              note
              tags
              verifiedEmail
              validEmailAddress
              numberOfOrders
              amountSpent {
                amount
                currencyCode
              }
              defaultAddress {
                address1
                address2
                city
                company
                country
                countryCodeV2
                firstName
                lastName
                phone
                province
                provinceCode
                zip
              }
              addresses {
                address1
                address2
                city
                company
                country
                countryCodeV2
                firstName
                lastName
                phone
                province
                provinceCode
                zip
              }
            }
          }
        }
      }
    `,
  pages: `
      query GetPages($cursor: String) {
        pages(first: ${PAGE_SIZE}, after: $cursor) {
          pageInfo { hasNextPage endCursor }
          edges {
            node {
              id
              title
              handle
              body
              createdAt
              updatedAt
            }
          }
        }
      }
    `,
  blogs: `
      query GetBlogs($cursor: String) {
        blogs(first: ${PAGE_SIZE}, after: $cursor) {
          pageInfo { hasNextPage endCursor }
          edges {
            node {
              id
              title
              handle
            }
          }
        }
      }
    `,
  orders: `
      query GetOrders($cursor: String) {
        orders(first: ${PAGE_SIZE}, after: $cursor) {
          pageInfo { hasNextPage endCursor }
          edges {
            node {
              id
              name
              createdAt
              displayFinancialStatus
              totalPriceSet {
                shopMoney {
                  amount
                  currencyCode
                }
              }
            }
          }
        }
      }
    `,
  single_article: `
  query GetArticle($id: ID!) {
    article(id: $id) {
      id
      title
      handle
      body
      author {
        name
      }
      createdAt
      publishedAt
      blog {
        id
        title
      }
    }
  }
    `,
  articles: `
      query GetAllArticles($cursor: String) {
        articles(first: ${PAGE_SIZE}, after: $cursor) {
          pageInfo { hasNextPage endCursor }
          edges {
            node {
              id
              title
              handle
              body
              author { name }
              createdAt
              publishedAt
              blog {
                id
                title
              }
            }
          }
        }
      }
    `,
  images: `
    query GetAllMedia($cursor: String) {
      files(
        first: ${PAGE_SIZE}
        after: $cursor
        query: "-media_type:EXTERNAL_VIDEO"
      ) {
        pageInfo { hasNextPage endCursor }
        edges {
          node {
            id
            alt
            createdAt
            fileStatus
            fileErrors {
              code
              message
            }
            preview {
              image {
                url
                width
                height
              }
            }
            ... on MediaImage {
              mimeType
              image {
                url
                width
                height
                altText
              }
              originalSource {
                fileSize
              }
            }
            ... on Video {
              duration
              originalSource {
                fileSize
                mimeType
                format
                height
                width
              }
            }
            ... on Model3d {
              sources {
                url
                format
                mimeType
                filesize
              }
            }
            ... on GenericFile {
              url
              originalFileSize
              mimeType
            }
          }
        }
      }
    }
  `,
  products: `
      query GetAllProducts($cursor: String) {
        products(first: ${PAGE_SIZE}, after: $cursor) {
          pageInfo { hasNextPage endCursor }
          edges {
            node {
              id
              title
              handle
              description
              descriptionHtml
              vendor
              productType
              tags
              status
              createdAt
              updatedAt
              publishedAt
              onlineStoreUrl
              totalInventory
              featuredImage {
                url
                altText
                width
                height
              }
              images(first: 20) {
                edges {
                  node {
                    url
                    altText
                    width
                    height
                  }
                }
              }
              options {
                name
                values
              }
              priceRangeV2 {
                minVariantPrice { amount currencyCode }
                maxVariantPrice { amount currencyCode }
              }
              variants(first: 100) {
                edges {
                  node {
                    id
                    title
                    sku
                    price
                    compareAtPrice
                    inventoryQuantity
                    availableForSale
                    selectedOptions { name value }
                    image { url altText }
                  }
                }
              }
            }
          }
        }
      }
    `,
  coupons: `
      query GetCoupons($cursor: String) {
        discountNodes(first: ${PAGE_SIZE}, after: $cursor) {
          pageInfo { hasNextPage endCursor }
          edges {
            node {
              id
              discount {
                __typename
                ... on DiscountCodeBasic {
                  title
                  summary
                  status
                  startsAt
                  endsAt
                  usageLimit
                  appliesOncePerCustomer
                  codes(first: 50) {
                    nodes { code }
                  }
                  combinesWith {
                    orderDiscounts
                    productDiscounts
                    shippingDiscounts
                  }
                  customerGets {
                    appliesOnOneTimePurchase
                    appliesOnSubscription
                    items {
                      __typename
                      ... on AllDiscountItems {
                        allItems
                      }
                      ... on DiscountProducts {
                        products(first: 100) {
                          nodes {
                            id
                            title
                            handle
                          }
                        }
                        productVariants(first: 100) {
                          nodes {
                            id
                            title
                            sku
                            product {
                              id
                              title
                              handle
                            }
                          }
                        }
                      }
                      ... on DiscountCollections {
                        collections(first: 100) {
                          nodes {
                            id
                            title
                            handle
                          }
                        }
                      }
                    }
                    value {
                      __typename
                      ... on DiscountPercentage {
                        percentage
                      }
                      ... on DiscountAmount {
                        amount {
                          amount
                          currencyCode
                        }
                        appliesOnEachItem
                      }
                    }
                  }
                  minimumRequirement {
                    __typename
                    ... on DiscountMinimumQuantity {
                      greaterThanOrEqualToQuantity
                    }
                    ... on DiscountMinimumSubtotal {
                      greaterThanOrEqualToSubtotal {
                        amount
                        currencyCode
                      }
                    }
                  }
                }
                ... on DiscountCodeFreeShipping {
                  title
                  summary
                  status
                  startsAt
                  endsAt
                  usageLimit
                  appliesOncePerCustomer
                  codes(first: 50) {
                    nodes { code }
                  }
                  combinesWith {
                    orderDiscounts
                    productDiscounts
                    shippingDiscounts
                  }
                  destinationSelection {
                    __typename
                  }
                  minimumRequirement {
                    __typename
                    ... on DiscountMinimumQuantity {
                      greaterThanOrEqualToQuantity
                    }
                    ... on DiscountMinimumSubtotal {
                      greaterThanOrEqualToSubtotal {
                        amount
                        currencyCode
                      }
                    }
                  }
                }
                ... on DiscountCodeBxgy {
                  title
                  summary
                  status
                  startsAt
                  endsAt
                  usageLimit
                  appliesOncePerCustomer
                  usesPerOrderLimit
                  codes(first: 50) {
                    nodes { code }
                  }
                }
              }
            }
          }
        }
      }
    `,
};

type DiscountNodeRecord = {
  id: string;
  discount: {
    __typename: string;
    [key: string]: any;
  };
};

function normalizeCouponsFromDiscountNode(
  node: DiscountNodeRecord,
): ShopifyCoupon[] {
  const discount = node.discount;
  const codes =
    discount.codes?.nodes
      ?.map((entry: { code?: string }) => entry.code?.trim())
      .filter(Boolean) ?? [];

  if (codes.length === 0) {
    return [];
  }

  const base: Pick<
    ShopifyCoupon,
    | "sourceDiscountId"
    | "sourceType"
    | "title"
    | "summary"
    | "startsAt"
    | "endsAt"
    | "status"
    | "usageLimit"
    | "appliesOncePerCustomer"
  > = {
    sourceDiscountId: node.id,
    sourceType: discount.__typename,
    title: discount.title ?? "",
    summary: discount.summary ?? "",
    startsAt: discount.startsAt ?? "",
    endsAt: discount.endsAt ?? null,
    status: discount.status ?? null,
    usageLimit: discount.usageLimit ?? null,
    appliesOncePerCustomer: Boolean(discount.appliesOncePerCustomer),
  };

  if (discount.__typename === "DiscountCodeBasic") {
    const value = discount.customerGets?.value;
    const items = discount.customerGets?.items;
    const minimumRequirement = discount.minimumRequirement;

    const productIds =
      items?.products?.nodes?.map((product: { id: string }) => product.id) ??
      [];
    const variantProductIds =
      items?.productVariants?.nodes
        ?.map((variant: { product?: { id?: string } }) => variant.product?.id)
        .filter(Boolean) ?? [];
    const collectionNames =
      items?.collections?.nodes
        ?.map((collection: { title?: string }) => collection.title)
        .filter(Boolean) ?? [];
    const minimumKind =
      minimumRequirement?.__typename === "DiscountMinimumQuantity"
        ? "quantity"
        : minimumRequirement?.__typename === "DiscountMinimumSubtotal"
          ? "subtotal"
          : null;

    const discountType =
      value?.__typename === "DiscountPercentage"
        ? "percentage"
        : value?.__typename === "DiscountAmount"
          ? "fixed_amount"
          : "unsupported";

    const couponAmount =
      value?.__typename === "DiscountPercentage"
        ? Number(value.percentage) * 100
        : value?.__typename === "DiscountAmount"
          ? Number(value.amount?.amount ?? 0)
          : 0;

    const restrictionIds = Array.from(
      new Set([...productIds, ...variantProductIds]),
    );
    const supported =
      discountType !== "unsupported" &&
      collectionNames.length === 0 &&
      minimumKind !== "quantity";
    const notes: string[] = [];

    if (collectionNames.length > 0) {
      notes.push(
        `Shopify collection restrictions were detected: ${collectionNames.join(", ")}`,
      );
    }

    if (minimumKind === "quantity") {
      notes.push(
        "Shopify minimum quantity rules cannot be mapped directly to WooCommerce coupons.",
      );
    }

    return codes.map((code: string) => ({
      ...base,
      id: `${node.id}:${code}`,
      code,
      discountType,
      couponAmount,
      discountCurrency: value?.amount?.currencyCode ?? null,
      appliesOnEachItem: Boolean(value?.appliesOnEachItem),
      productIds: restrictionIds,
      minimumRequirement:
        minimumKind === "subtotal"
          ? {
              type: minimumKind,
              value: Number(
                minimumRequirement.greaterThanOrEqualToSubtotal?.amount ?? 0,
              ),
              currencyCode:
                minimumRequirement.greaterThanOrEqualToSubtotal?.currencyCode ??
                null,
            }
          : minimumKind === "quantity"
            ? {
                type: minimumKind,
                value: Number(
                  minimumRequirement.greaterThanOrEqualToQuantity ?? 0,
                ),
                currencyCode: null,
              }
            : null,
      notes,
      supported,
    }));
  }

  if (discount.__typename === "DiscountCodeFreeShipping") {
    const minimumRequirement = discount.minimumRequirement;
    const minimumKind =
      minimumRequirement?.__typename === "DiscountMinimumQuantity"
        ? "quantity"
        : minimumRequirement?.__typename === "DiscountMinimumSubtotal"
          ? "subtotal"
          : null;

    const notes: string[] = [];
    if (minimumKind === "quantity") {
      notes.push(
        "Shopify minimum quantity rules cannot be mapped directly to WooCommerce coupons.",
      );
    }
    const supported =
      minimumKind !== "quantity" &&
      (!discount.destinationSelection?.__typename ||
        discount.destinationSelection.__typename === "DiscountCountryAll");

    if (
      discount.destinationSelection?.__typename &&
      discount.destinationSelection.__typename !== "DiscountCountryAll"
    ) {
      notes.push(
        "Shipping destination restrictions were detected and will be preserved as a note only.",
      );
    }

    return codes.map((code: string) => ({
      ...base,
      id: `${node.id}:${code}`,
      code,
      discountType: "free_shipping",
      couponAmount: 0,
      discountCurrency: null,
      appliesOnEachItem: false,
      productIds: [],
      minimumRequirement:
        minimumKind === "subtotal"
          ? {
              type: minimumKind,
              value: Number(
                minimumRequirement.greaterThanOrEqualToSubtotal?.amount ?? 0,
              ),
              currencyCode:
                minimumRequirement.greaterThanOrEqualToSubtotal?.currencyCode ??
                null,
            }
          : minimumKind === "quantity"
            ? {
                type: minimumKind,
                value: Number(
                  minimumRequirement.greaterThanOrEqualToQuantity ?? 0,
                ),
                currencyCode: null,
              }
            : null,
      notes,
      supported,
    }));
  }

  return codes.map((code: string) => ({
    ...base,
    id: `${node.id}:${code}`,
    code,
    discountType: "unsupported",
    couponAmount: 0,
    discountCurrency: null,
    appliesOnEachItem: false,
    productIds: [],
    minimumRequirement: null,
    notes: [`Unsupported Shopify coupon type: ${discount.__typename}`],
    supported: false,
  }));
}

type Props = {
  shopDomain: string;
  accessToken: string;
  query: string;
  variables: Record<string, unknown>;
};

async function shopifyGraphQL({
  accessToken,
  query,
  shopDomain,
  variables,
}: Props) {
  // Bounded, semantic cache key: a short digest of query + variables.
  // (Previously the raw query text + serialized variables — plus the
  // access token, via unstable_cache's argument serialization — were
  // embedded verbatim into the cache key.)
  const argsDigest = createHash("sha256")
    .update(query)
    .update(JSON.stringify(variables ?? {}))
    .digest("hex")
    .slice(0, 32);

  const cachedData = unstable_cache(
    async () => {
      const res = await fetch(
        `https://${shopDomain}/admin/api/${API_VERSION}/graphql.json`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Shopify-Access-Token": accessToken,
          },
          body: JSON.stringify({
            query,
            variables,
          }),
          cache: "no-store",
        },
      );

      if (!res.ok) {
        const errorBody = await res.text();

        throw new Error(
          errorBody || `Shopify request failed with status ${res.status}`,
        );
      }

      const json = await res.json();

      if (json.errors) {
        console.error(json.errors);
        throw new Error("Shopify query error");
      }

      return json;
    },
    // accessToken is intentionally bound in this closure, NOT passed as an
    // argument — so it never becomes part of the cache key material.
    [`store-data:${shopDomain}:${argsDigest}`],
    {
      revalidate: REVALIDATE_IN,
      tags: [`store_data_${shopDomain}`],
    },
  );

  return cachedData();
}

/**
 * Inspects Shopify's cost-based throttle status and waits briefly
 * if the available rate-limit budget is running low.
 */
async function throttleBetweenReq(json: any) {
  const throttleStatus = json.extensions?.cost?.throttleStatus;
  if (
    throttleStatus &&
    throttleStatus.currentlyAvailable < throttleStatus.maximumAvailable * 0.2
  ) {
    const restoreRate = throttleStatus.restoreRate || 50; // points per second
    const waitMs = Math.ceil((1000 / restoreRate) * 50);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
}

async function fetchAllResources(
  resources: ShopifyResources,
  shopDomain: string,
  accessToken: string,
  blogId?: string,
) {
  const allNodes: any[] = [];

  let cursor: string | null = null;
  let hasNextPage = true;

  while (hasNextPage) {
    let json: any;
    let edges: any[];
    let pageInfo: {
      hasNextPage: boolean;
      endCursor: string | null;
    };

    if (resources === "single_article") {
      if (!blogId) {
        throw new Error("blogId is required");
      }

      json = await shopifyGraphQL({
        accessToken: accessToken,
        query: QUERY_MAP.single_article,
        variables: {
          id: blogId,
        },
        shopDomain: shopDomain,
      });

      const article = json.data?.article;

      if (!article) {
        throw new Error("Article not found");
      }

      allNodes.push({
        ...article,
      });

      return allNodes;
    } else if (resources === "articles") {
      json = await shopifyGraphQL({
        accessToken: accessToken,
        query: QUERY_MAP.articles,
        shopDomain: shopDomain,
        variables: {
          cursor,
        },
      });

      edges = json.data.articles.edges;
      pageInfo = json.data.articles.pageInfo;

      for (const edge of edges) {
        const { blog, ...article } = edge.node;

        allNodes.push({
          ...article,
          blogId: blog?.id,
          blogTitle: blog?.title,
        });
      }
    } else if (resources === "products") {
      json = await shopifyGraphQL({
        accessToken,
        query: QUERY_MAP.products,
        shopDomain,
        variables: { cursor },
      });

      edges = json.data.products.edges;
      pageInfo = json.data.products.pageInfo;

      for (const edge of edges) {
        const { images, variants, ...product } = edge.node;

        allNodes.push({
          ...product,
          images: images?.edges?.map((e: any) => e.node) ?? [],
          variants: variants?.edges?.map((e: any) => e.node) ?? [],
        });
      }
    } else if (resources === "images") {
      json = await shopifyGraphQL({
        accessToken,
        query: QUERY_MAP.images,
        shopDomain,
        variables: { cursor },
      });

      edges = json.data.files.edges; // ← "files", not "images"
      pageInfo = json.data.files.pageInfo;

      for (const edge of edges) {
        allNodes.push(edge.node);
      }
    } else if (resources === "coupons") {
      json = await shopifyGraphQL({
        accessToken,
        query: QUERY_MAP.coupons,
        shopDomain,
        variables: { cursor },
      });

      edges = json.data.discountNodes.edges;
      pageInfo = json.data.discountNodes.pageInfo;

      for (const edge of edges) {
        allNodes.push(...normalizeCouponsFromDiscountNode(edge.node));
      }
    } else {
      json = await shopifyGraphQL({
        accessToken: accessToken,
        query: QUERY_MAP[resources],
        shopDomain: shopDomain,
        variables: {
          cursor,
        },
      });

      edges = json.data[resources].edges;
      pageInfo = json.data[resources].pageInfo;

      for (const edge of edges) {
        allNodes.push(edge.node);
      }
    }

    hasNextPage = pageInfo.hasNextPage;
    cursor = pageInfo.endCursor;

    await throttleBetweenReq(json);
  }

  return allNodes;
}

/**
 * Fetches a single page of Shopify resources starting at the given cursor.
 * Returns { items, pageInfo } for batched client-side fetching.
 */
async function fetchSinglePage(
  resources: ShopifyResources,
  shopDomain: string,
  accessToken: string,
  blogId?: string,
  cursor?: string,
  pageSize: number = 50,
): Promise<{ items: any[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } }> {
  let json: any;
  let edges: any[];
  let pageInfo: {
    hasNextPage: boolean;
    endCursor: string | null;
  };

  if (resources === "single_article") {
    if (!blogId) {
      throw new Error("blogId is required");
    }

    json = await shopifyGraphQL({
      accessToken: accessToken,
      query: QUERY_MAP.single_article,
      variables: {
        id: blogId,
      },
      shopDomain: shopDomain,
    });

    const article = json.data?.article;

    if (!article) {
      throw new Error("Article not found");
    }

    return {
      items: [{ ...article }],
      pageInfo: { hasNextPage: false, endCursor: null },
    };
  } else if (resources === "articles") {
    json = await shopifyGraphQL({
      accessToken: accessToken,
      query: QUERY_MAP.articles,
      shopDomain: shopDomain,
      variables: {
        first: pageSize,
        after: cursor || null,
      },
    });

    edges = json.data.articles.edges;
    pageInfo = json.data.articles.pageInfo;

    return {
      items: edges.map((edge: any) => {
        const { blog, ...article } = edge.node;
        return { ...article, blogId: blog?.id, blogTitle: blog?.title };
      }),
      pageInfo,
    };
  } else if (resources === "products") {
    json = await shopifyGraphQL({
      accessToken,
      query: QUERY_MAP.products,
      shopDomain,
      variables: { first: pageSize, after: cursor || null },
    });

    edges = json.data.products.edges;
    pageInfo = json.data.products.pageInfo;

    return {
      items: edges.map((edge: any) => {
        const { images, variants, ...product } = edge.node;
        return {
          ...product,
          images: images?.edges?.map((e: any) => e.node) ?? [],
          variants: variants?.edges?.map((e: any) => e.node) ?? [],
        };
      }),
      pageInfo,
    };
  } else if (resources === "images") {
    json = await shopifyGraphQL({
      accessToken: accessToken,
      query: QUERY_MAP.images,
      shopDomain,
      variables: { first: pageSize, after: cursor || null },
    });

    edges = json.data.files.edges;
    pageInfo = json.data.files.pageInfo;

    return {
      items: edges.map((edge: any) => edge.node),
      pageInfo,
    };
  } else if (resources === "coupons") {
    json = await shopifyGraphQL({
      accessToken: accessToken,
      query: QUERY_MAP.coupons,
      shopDomain,
      variables: { first: pageSize, after: cursor || null },
    });

    edges = json.data.discountNodes.edges;
    pageInfo = json.data.discountNodes.pageInfo;

    return {
      items: edges.flatMap((edge: any) => normalizeCouponsFromDiscountNode(edge.node)),
      pageInfo,
    };
  } else {
    json = await shopifyGraphQL({
      accessToken: accessToken,
      query: QUERY_MAP[resources],
      shopDomain,
      variables: { first: pageSize, after: cursor || null },
    });

    edges = json.data[resources].edges;
    pageInfo = json.data[resources].pageInfo;

    return {
      items: edges.map((edge: any) => edge.node),
      pageInfo,
    };
  }
}

export async function GET(
  req: NextRequest,
  { params }: { params: { resources: ShopifyResources } }, // path params shopify/[resources]/route.ts
) {
  const { resources } = params;

  if (!QUERY_MAP[resources]) {
    return NextResponse.json({ message: "Unknown resource" }, { status: 400 });
  }

  const shopDomain = req.nextUrl.searchParams.get("shop");
  const blogId = req.nextUrl.searchParams.get("blogId");
  const cursor = req.nextUrl.searchParams.get("cursor");
  const pageSize = req.nextUrl.searchParams.get("page_size");

  if (!shopDomain) {
    return NextResponse.json(
      { message: "Missing shop parameter" },
      { status: 400 },
    );
  }

  try {
    const { error } = await requireUser();
    if (error) return error;

    const result = await pool.query(
      `
        SELECT 
          s."accessToken",
          s."refreshToken",
          s."expires",
          s."refreshTokenExpires",
          sc.status
        FROM shopify."Session" s
        JOIN shopify_connections sc
          ON sc.shop_domain = s.shop
        WHERE s.shop = $1
      `,
      [shopDomain],
    );

    const credential = result[0];

    if (!credential) {
      return NextResponse.json({ message: "Shop not found" }, { status: 404 });
    }

    if (credential.status !== "CONNECTED") {
      return NextResponse.json(
        { message: "Shopify connection is not active" },
        { status: 400 },
      );
    }

    let accessToken = credential.accessToken;

    const expiresAt = new Date(credential.expires).getTime();

    if (Date.now() >= expiresAt) {
      const refreshed = await refreshShopifyAccessToken(
        shopDomain,
        credential.refreshToken,
      );

      accessToken = refreshed.access_token;

      await pool.query(
        `
          UPDATE shopify."Session"
          SET
            "accessToken" = $1,
            "refreshToken" = $2,
            "expires" = NOW() + ($3 * interval '1 second'),
            "refreshTokenExpires" = NOW() + ($4 * interval '1 second')
          WHERE shop = $5
          `,
        [
          refreshed.access_token,
          refreshed.refresh_token,
          refreshed.expires_in,
          refreshed.refresh_token_expires_in,
          shopDomain,
        ],
      );
    }

    const normalizedBlogId = blogId
      ? blogId.startsWith("gid://shopify/Article/")
        ? blogId
        : `gid://shopify/Article/${blogId}`
      : undefined;

    const PAGE_SIZE = pageSize ? parseInt(pageSize, 10) : 50;

    // Batched mode: fetch a single page when cursor or page_size is provided.
    // Otherwise fetch all pages (backward compatible).
    if (cursor || pageSize) {
      const result = await fetchSinglePage(
        resources,
        shopDomain,
        accessToken,
        normalizedBlogId,
        cursor || undefined,
        PAGE_SIZE,
      );
      return NextResponse.json(result, { status: 200 });
    }

    const allNodes = await fetchAllResources(
      resources,
      shopDomain,
      accessToken,
      normalizedBlogId,
    );

    return NextResponse.json(allNodes);
  } catch (error: any) {
    return NextResponse.json(
      { message: "Something went wrong" },
      { status: 500 },
    );
  }
}

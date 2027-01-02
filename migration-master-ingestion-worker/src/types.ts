export type Direction = "shopify_to_wp" | "wp_to_shopify";

export type IngestionRunRequest = {
  runId: string;
  userId: string;
  projectId: string;
  direction: Direction;
  resource: string;
  sourceHost: string;
  sourceUrl: string;
  sourceToken: string;
  wooConsumerKey?: string;
  wooConsumerSecret?: string;
  totalPages: number;
};

export type IngestionWorkflowParams = {
  runId: string;
  userId: string;
  projectId: string;
  direction: Direction;
  resource: string;
  sourceHost: string;
  sourceUrl: string;
  encryptedSourceToken?: string;
  wooConsumerKey?: string;
  wooConsumerSecret?: string;
  totalPages: number;
};

export type IngestionWorkflowResult = {
  runId: string;
  initializedAt: string;
  completedAt: string;
  snapshotId: string;
  totalItems: number;
};

export type Env = {
  INGESTION_WORKFLOW: Workflow<IngestionWorkflowParams>;
  INGESTION_AUTH_SECRET: string;
  DATABASE_URL: string;
  UPSTASH_REDIS_REST_URL: string;
  UPSTASH_REDIS_REST_TOKEN: string;
  NEON_STORAGE_BUCKET: string;
  NEON_STORAGE_ENDPOINT: string;
  NEON_STORAGE_REGION: string;
  NEON_STORAGE_ACCESS_KEY_ID: string;
  NEON_STORAGE_SECRET_ACCESS_KEY: string;
  INGESTION_MAX_PAGES_PER_RUN: string;
  INGESTION_CHUNK_SIZE: string;
  INGESTION_SIGNATURE_MAX_AGE_SECONDS: string;
  SAAS_URL: string;
  SAAS_PUBLISH_SECRET: string;
};


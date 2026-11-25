import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing env variable: ${name}`);
  return value;
}

function num(name: string, fallback: number): number {
  const value = process.env[name];
  return value ? Number(value) : fallback;
}

export const config = {
  port: num("PORT", 4000),
  jwtSecret: required("JWT_SECRET"),
  frontendUrl: required("FRONTEND_URL"),
  google: {
    clientId: required("GOOGLE_CLIENT_ID"),
    clientSecret: required("GOOGLE_CLIENT_SECRET"),
    redirectUri: required("GOOGLE_REDIRECT_URI"),
  },
  slack: {
    clientId: required("SLACK_CLIENT_ID"),
    clientSecret: required("SLACK_CLIENT_SECRET"),
    redirectUri: required("SLACK_REDIRECT_URI"),
  },
  databaseUrl: required("DATABASE_URL"),
  redisUrl: required("REDIS_URL"),
  elasticsearchUrl: process.env.ELASTICSEARCH_URL ?? "http://localhost:9200",
  worker: {
    concurrency: num("WORKER_CONCURRENCY", 5),
    minDelayMs: num("MIN_DELAY_BETWEEN_EMAILS_MS", 2000),
    maxEmailsPerHourPerSender: num("MAX_EMAILS_PER_HOUR_PER_SENDER", 100),
    staleProcessingMs: num("STALE_PROCESSING_MS", 300000),
  },
};
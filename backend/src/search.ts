import { Client } from "@elastic/elasticsearch";
import { Email } from "@prisma/client";
import { config } from "./config";
import { prisma } from "./db";

export const es = new Client({
  node: config.elasticsearchUrl,
  requestTimeout: 3000,
  maxRetries: 1,
});

const INDEX = "emails";

export async function ensureIndex() {
  const exists = await es.indices.exists({ index: INDEX });
  if (exists) return;
  await es.indices.create({
    index: INDEX,
    mappings: {
      properties: {
        userId: { type: "keyword" },
        senderId: { type: "keyword" },
        toEmail: { type: "text", fields: { raw: { type: "keyword" } } },
        subject: { type: "text" },
        body: { type: "text" },
        status: { type: "keyword" },
        scheduledAt: { type: "date" },
        sentAt: { type: "date" },
      },
    },
  });
}

export async function indexEmail(email: Email) {
  try {
    await es.index({
      index: INDEX,
      id: email.id,
      document: {
        userId: email.userId,
        senderId: email.senderId,
        toEmail: email.toEmail,
        subject: email.subject,
        body: email.body,
        status: email.status,
        scheduledAt: email.scheduledAt,
        sentAt: email.sentAt,
      },
    });
  } catch (err) {
    console.error("[search] index failed", err);
  }
}

export async function searchEmails(userId: string, q: string) {
  try {
    const result = await es.search({
      index: INDEX,
      size: 50,
      sort: [{ scheduledAt: { order: "desc" } }],
      query: {
        bool: {
          filter: [{ term: { userId } }],
          must: q
            ? [{ multi_match: { query: q, fields: ["subject^2", "toEmail", "body"], fuzziness: "AUTO" } }]
            : [{ match_all: {} }],
        },
      },
    });
    return result.hits.hits.map((hit) => ({ id: hit._id, ...(hit._source as object) }));
  } catch (err) {
    console.error("[search] Elasticsearch unavailable, using MySQL fallback");
    return prisma.email.findMany({
      where: {
        userId,
        ...(q
          ? {
              OR: [
                { subject: { contains: q } },
                { toEmail: { contains: q } },
                { body: { contains: q } },
              ],
            }
          : {}),
      },
      orderBy: { scheduledAt: "desc" },
      take: 50,
    });
  }
}

export async function backfill() {
  const emails = await prisma.email.findMany();
  for (const email of emails) await indexEmail(email);
  return emails.length;
}
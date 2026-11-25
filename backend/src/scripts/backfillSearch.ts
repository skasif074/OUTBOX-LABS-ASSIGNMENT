import { ensureIndex, backfill } from "../search";
import { prisma } from "../db";

async function main() {
  await ensureIndex();
  const count = await backfill();
  console.log(`Indexed ${count} emails`);
  await prisma.$disconnect();
}

main();
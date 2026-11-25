import { prisma } from "../db";
import { emailQueue } from "../queue";
import { es } from "../search";

async function main() {
  const dev = await prisma.user.findUnique({ where: { email: "dev@local.test" } });
  if (!dev) {
    console.log("No dev user");
    process.exit(0);
  }
  const deleted = await prisma.email.deleteMany({ where: { userId: dev.id } });
  await emailQueue.obliterate({ force: true });
  await es.deleteByQuery({ index: "emails", query: { term: { userId: dev.id } }, refresh: true });
  console.log(`Deleted ${deleted.count} emails, cleared queue and search index entries`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
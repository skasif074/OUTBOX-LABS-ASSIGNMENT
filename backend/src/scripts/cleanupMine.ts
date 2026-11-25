import { prisma } from "../db";
import { emailQueue } from "../queue";
import { es } from "../search";

async function main() {
  const user = await prisma.user.findUnique({ where: { email: "skasifx86@gmail.com" } });
  if (!user) throw new Error("User not found");
  const deleted = await prisma.email.deleteMany({
    where: { userId: user.id, status: { in: ["SCHEDULED", "PROCESSING"] } },
  });
  await emailQueue.obliterate({ force: true });
  await es.deleteByQuery({
    index: "emails",
    query: { bool: { filter: [{ term: { userId: user.id } }, { terms: { status: ["SCHEDULED", "PROCESSING"] } }] } },
    refresh: true,
  });
  console.log(`Deleted ${deleted.count} unsent emails and cleared the queue`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
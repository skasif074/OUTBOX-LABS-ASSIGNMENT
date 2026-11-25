import { prisma } from "../db";

const COUNT = Number(process.argv[2] ?? 3);

type EtherealAccount = {
  status: string;
  user: string;
  pass: string;
  smtp: { host: string; port: number; secure: boolean };
};

async function createEtherealAccount(): Promise<EtherealAccount> {
  const res = await fetch("https://api.nodemailer.com/user", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ requestor: "reachinbox-assignment", version: "1.0" }),
  });
  if (!res.ok) throw new Error(`Ethereal API failed: ${res.status}`);
  const acc = (await res.json()) as EtherealAccount;
  if (acc.status !== "success") throw new Error("Ethereal account creation failed");
  return acc;
}

async function main() {
  let user = await prisma.user.findFirst();
  if (!user) {
    user = await prisma.user.create({
      data: { googleId: "dev-user", email: "dev@local.test", name: "Dev User" },
    });
  }

  for (let i = 0; i < COUNT; i++) {
    const acc = await createEtherealAccount();
    const sender = await prisma.sender.create({
      data: {
        userId: user.id,
        fromEmail: acc.user,
        smtpHost: acc.smtp.host,
        smtpPort: acc.smtp.port,
        smtpUser: acc.user,
        smtpPass: acc.pass,
      },
    });
    console.log(`Sender ${i + 1}: ${sender.fromEmail}`);
  }

  await prisma.$disconnect();
}

main();
import { Role } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';

async function main(): Promise<void> {
  const emailArg = process.argv[2]?.trim().toLowerCase() || env.ADMIN_EMAIL.trim().toLowerCase();

  if (!emailArg) {
    console.error('Usage: pnpm admin:promote <email> (or set ADMIN_EMAIL in .env)');
    process.exit(1);
  }

  const user = await prisma.user.findUnique({ where: { email: emailArg } });
  if (!user) {
    console.error(`No user found with email: ${emailArg}. Sign up first, then run this command.`);
    process.exit(1);
  }

  if (user.role === Role.ADMIN) {
    console.log(`User ${user.email} is already an ADMIN.`);
    return;
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { role: Role.ADMIN },
    select: { id: true, email: true, name: true, role: true },
  });

  console.log('Successfully promoted user to ADMIN:', updated);
}

main()
  .catch((err) => {
    console.error('Failed to promote admin:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

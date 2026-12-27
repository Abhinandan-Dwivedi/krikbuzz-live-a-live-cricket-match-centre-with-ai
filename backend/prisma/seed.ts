import bcrypt from 'bcryptjs';
import { Role } from '@prisma/client';
import { env } from '../src/config/env';
import { prisma } from '../src/lib/prisma';
import { ensureDemoMatchSeeded } from '../src/modules/matches/simulator.service';

async function main(): Promise<void> {
  await ensureDemoMatchSeeded();

  const adminEmail = env.ADMIN_EMAIL.trim().toLowerCase();
  if (adminEmail) {
    const existing = await prisma.user.findUnique({ where: { email: adminEmail } });
    if (existing) {
      if (existing.role !== Role.ADMIN) {
        await prisma.user.update({
          where: { id: existing.id },
          data: { role: Role.ADMIN },
        });
        console.log(`Promoted existing user ${adminEmail} to ADMIN`);
      } else {
        console.log(`Admin user ${adminEmail} already configured`);
      }
    } else {
      const initialPassword = process.env.ADMIN_INITIAL_PASSWORD?.trim();
      if (initialPassword && initialPassword.length >= 6) {
        const passwordHash = await bcrypt.hash(initialPassword, 10);
        await prisma.user.create({
          data: {
            email: adminEmail,
            name: 'Krikbuzz Admin',
            passwordHash,
            role: Role.ADMIN,
          },
        });
        console.log(`Created bootstrap ADMIN user: ${adminEmail}`);
      } else {
        console.log(
          `ADMIN_EMAIL (${adminEmail}) is not signed up yet. Sign up via /signup and run "pnpm admin:promote ${adminEmail}" or set ADMIN_INITIAL_PASSWORD when seeding.`,
        );
      }
    }
  }

  console.log('Database seed complete.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

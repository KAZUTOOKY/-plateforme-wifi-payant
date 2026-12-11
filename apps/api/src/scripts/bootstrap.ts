import 'dotenv/config';
import { AdminRole, Prisma, PrismaClient } from '@prisma/client';
import { hash } from '@node-rs/argon2';

async function bootstrap(): Promise<void> {
  const email = process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_SUPER_ADMIN_PASSWORD;
  if (!email || !password || password.length < 12) {
    throw new Error(
      'Set BOOTSTRAP_SUPER_ADMIN_EMAIL and a BOOTSTRAP_SUPER_ADMIN_PASSWORD of at least 12 characters.',
    );
  }

  const prisma = new PrismaClient();
  try {
    const passwordHash = await hash(password, {
      memoryCost: 19_456,
      timeCost: 2,
      parallelism: 1,
    });
    const created = await prisma.$transaction(async (transaction) => {
      const existingEmail = await transaction.adminUser.findUnique({
        where: { email },
        select: { id: true },
      });
      if (existingEmail) return false;
      if ((await transaction.adminUser.count()) > 0) {
        throw new Error(
          'An administrator already exists; bootstrap will not create another super admin.',
        );
      }
      const admin = await transaction.adminUser.create({
        data: {
          name: 'Super administrateur',
          email,
          passwordHash,
          role: AdminRole.SUPER_ADMIN,
        },
      });
      await transaction.auditLog.create({
        data: {
          adminId: admin.id,
          action: 'BOOTSTRAP_SUPER_ADMIN_CREATED',
          resource: 'AdminUser',
          resourceId: admin.id,
        },
      });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    console.log(
      created
        ? `Bootstrap administrator created for ${email}.`
        : 'Bootstrap administrator already exists; no changes made.',
    );
  } finally {
    await prisma.$disconnect();
  }
}

void bootstrap();

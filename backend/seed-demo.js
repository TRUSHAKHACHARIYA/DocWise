// Local development only: creates (or resets) a verified demo user.
//   node seed-demo.js
// Refuses to run when NODE_ENV=production so a known password can never
// land in a live database.
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');

if (process.env.NODE_ENV === 'production') {
  console.error('seed-demo.js is for local development only; refusing to run with NODE_ENV=production.');
  process.exit(1);
}

const prisma = new PrismaClient();
const DEMO_EMAIL = 'demo@docwise.ai';
const DEMO_PASSWORD = 'password123';

async function main() {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);
  const user = await prisma.user.upsert({
    where: { email: DEMO_EMAIL },
    update: { passwordHash, verifiedAt: new Date() },
    create: {
      email: DEMO_EMAIL,
      passwordHash,
      name: 'Demo User',
      role: 'USER',
      verifiedAt: new Date(),
    },
  });
  console.log(`Demo user ready: ${user.email} / ${DEMO_PASSWORD}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => await prisma.$disconnect());

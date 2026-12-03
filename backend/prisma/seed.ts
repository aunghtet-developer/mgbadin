import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import bcrypt from 'bcryptjs';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
    console.log('Seeding database...');

    // Admin password must come from the environment — no hardcoded defaults.
    const adminUsername = process.env.SEED_ADMIN_USERNAME || 'admin';
    const adminPlainPassword = process.env.SEED_ADMIN_PASSWORD;
    if (!adminPlainPassword || adminPlainPassword.length < 8) {
        throw new Error('SEED_ADMIN_PASSWORD must be set (min 8 characters) to seed the admin user.');
    }

    const adminPassword = await bcrypt.hash(adminPlainPassword, 10);
    const admin = await prisma.user.upsert({
        where: { username: adminUsername },
        update: {}, // never overwrite an existing admin's password
        create: {
            username: adminUsername,
            passwordHash: adminPassword,
            role: 'ADMIN',
            balance: 0,
        },
    });
    console.log(`Admin user ready: ${admin.username}`);

    // Optional demo collector — only created when explicitly requested
    const demoPassword = process.env.SEED_DEMO_USER_PASSWORD;
    if (demoPassword) {
        const user = await prisma.user.upsert({
            where: { username: 'user' },
            update: {},
            create: {
                username: 'user',
                passwordHash: await bcrypt.hash(demoPassword, 10),
                role: 'COLLECTOR',
                balance: 0,
            },
        });
        console.log(`Demo collector ready: ${user.username}`);
    }

    // Create a default game phase
    const phase = await prisma.gamePhase.upsert({
        where: { id: '00000000-0000-0000-0000-000000000001' },
        update: {},
        create: {
            id: '00000000-0000-0000-0000-000000000001',
            name: 'Jan-07',
            active: true,
            globalLimit: 50000,
        },
    });
    console.log(`Created game phase: ${phase.name}`);

    console.log('Seeding completed!');
    await prisma.$disconnect();
}

main()
    .catch((e) => {
        console.error(e);
        process.exit(1);
    });

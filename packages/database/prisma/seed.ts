import { PrismaClient } from '../generated/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();
const permissions = ['patients.read','patients.write','patients.export','patients.medical.read','patients.medical.write','therapists.manage','appointments.manage','treatments.manage','finance.read','finance.manage','insurance.manage','users.manage','reports.read'];

async function main() {
  for (const key of permissions) await prisma.permission.upsert({ where: { key }, update: {}, create: { key, label: key.replace('.', ' ') } });
  const all = await prisma.permission.findMany();
  const roles = [
    { name:'ADMINISTRATOR', grants: permissions },
    { name:'RECEPTIONIST', grants:['patients.read','patients.write','patients.export','appointments.manage','finance.read','finance.manage','insurance.manage','reports.read'] },
    { name:'PHYSIOTHERAPIST', grants:['patients.read','patients.export','patients.medical.read','patients.medical.write','appointments.manage','treatments.manage','reports.read'] },
  ];
  for (const spec of roles) {
    const role = await prisma.role.upsert({ where:{name:spec.name}, update:{}, create:{name:spec.name} });
    for (const permission of all.filter((p) => spec.grants.includes(p.key))) await prisma.rolePermission.upsert({where:{roleId_permissionId:{roleId:role.id,permissionId:permission.id}},update:{},create:{roleId:role.id,permissionId:permission.id}});
  }
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim();
  const bootstrapPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!email || !bootstrapPassword || bootstrapPassword.length < 16 || bootstrapPassword === 'ChangeMe-123!') {
    throw new Error('Set BOOTSTRAP_ADMIN_EMAIL and a unique BOOTSTRAP_ADMIN_PASSWORD of at least 16 characters before seeding.');
  }
  const role = await prisma.role.findUniqueOrThrow({where:{name:'ADMINISTRATOR'}});
  const passwordHash = await bcrypt.hash(bootstrapPassword, 12);
  await prisma.user.upsert({where:{email},update:{},create:{email,passwordHash,firstName:'Clinic',lastName:'Administrator',roleId:role.id}});
  console.log(`Bootstrap administrator ready: ${email}`);
}
main().catch((error) => { console.error('Seed failed', error); process.exitCode = 1; }).finally(() => prisma.$disconnect());

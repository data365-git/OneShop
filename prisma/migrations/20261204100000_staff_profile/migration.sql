-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "birthDate" DATE,
ADD COLUMN     "workSchedule" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "lastLoginAt" TIMESTAMP(3),
ADD COLUMN     "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "tokensValidAfter" TIMESTAMP(3);


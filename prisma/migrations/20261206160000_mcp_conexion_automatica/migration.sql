-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "emaIssuers" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "OAuthAssertion" (
    "id" TEXT NOT NULL,
    "issuer" TEXT NOT NULL,
    "jti" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OAuthAssertion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OAuthAssertion_expiresAt_idx" ON "OAuthAssertion"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "OAuthAssertion_issuer_jti_key" ON "OAuthAssertion"("issuer", "jti");


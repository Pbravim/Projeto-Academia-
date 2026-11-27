BEGIN;

ALTER TABLE "users" ADD COLUMN "email_verified_at" TIMESTAMP(3);

CREATE TYPE "EmailVerificationDelivery" AS ENUM ('SENDING', 'SENT', 'FAILED');

CREATE TABLE "email_verification_challenges" (
    "user_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "delivery" "EmailVerificationDelivery" NOT NULL,

    CONSTRAINT "email_verification_challenges_pkey" PRIMARY KEY ("user_id"),
    CONSTRAINT "email_verification_challenges_user_id_fkey"
        FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Every email change, including maintenance and future account flows, invalidates proof
-- in the same transaction. Changing back to an old address also requires fresh proof.
CREATE FUNCTION invalidate_email_verification() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    NEW."email_verified_at" := NULL;
    DELETE FROM "email_verification_challenges" WHERE "user_id" = OLD."id";
    RETURN NEW;
END;
$$;

CREATE TRIGGER users_invalidate_email_verification
    BEFORE UPDATE OF "email" ON "users"
    FOR EACH ROW WHEN (OLD."email" IS DISTINCT FROM NEW."email")
    EXECUTE FUNCTION invalidate_email_verification();

COMMIT;

-- Sign out other sessions after a password change/reset.
ALTER TABLE "User" ADD COLUMN "passwordChangedAt" TIMESTAMP(3);

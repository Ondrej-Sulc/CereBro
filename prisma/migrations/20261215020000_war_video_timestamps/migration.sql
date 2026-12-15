ALTER TABLE "WarFightVideo"
    ADD COLUMN "startSeconds" INTEGER CHECK ("startSeconds" BETWEEN 0 AND 359999);

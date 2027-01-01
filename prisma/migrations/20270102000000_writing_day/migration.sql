-- 書いた字数（日ごと）：テーブルを足すだけ。既存のデータは変えない
-- CreateTable
CREATE TABLE "WritingDay" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "added" INTEGER NOT NULL DEFAULT 0,
    "removed" INTEGER NOT NULL DEFAULT 0
);

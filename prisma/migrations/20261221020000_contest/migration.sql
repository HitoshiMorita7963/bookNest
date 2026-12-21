-- 応募先（作品ごと）：テーブルを足すだけ。既存のデータは変えない
-- CreateTable
CREATE TABLE "Contest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "cols" INTEGER NOT NULL DEFAULT 40,
    "rows" INTEGER NOT NULL DEFAULT 40,
    "minPages" INTEGER,
    "maxPages" INTEGER,
    "minChars" INTEGER,
    "maxChars" INTEGER,
    "deadline" DATETIME,
    "url" TEXT,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Contest_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "NovelProject" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "Contest_projectId_idx" ON "Contest"("projectId");

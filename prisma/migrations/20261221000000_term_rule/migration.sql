-- 表記の決まり（作品ごと）：テーブルを足すだけ。既存のデータは変えない
-- CreateTable
CREATE TABLE "TermRule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "preferred" TEXT NOT NULL,
    "variants" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TermRule_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "NovelProject" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "TermRule_projectId_idx" ON "TermRule"("projectId");

-- シーン同士のつながり（プロットのマップ）：テーブルを足すだけ。既存のデータは変えない
-- CreateTable
CREATE TABLE "SceneLink" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'その他',
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SceneLink_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "NovelProject" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SceneLink_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "Scene" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SceneLink_toId_fkey" FOREIGN KEY ("toId") REFERENCES "Scene" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "SceneLink_projectId_idx" ON "SceneLink"("projectId");

-- CreateIndex
CREATE INDEX "SceneLink_toId_idx" ON "SceneLink"("toId");

-- CreateIndex
CREATE UNIQUE INDEX "SceneLink_fromId_toId_key" ON "SceneLink"("fromId", "toId");


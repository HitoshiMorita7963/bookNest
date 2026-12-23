-- しおり（作品ごとに1つ）：テーブルを足すだけ。既存のデータは変えない
-- CreateTable
CREATE TABLE "SceneBookmark" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "sceneId" TEXT NOT NULL,
    "pos" INTEGER NOT NULL DEFAULT 0,
    "anchor" TEXT NOT NULL DEFAULT '',
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SceneBookmark_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "NovelProject" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SceneBookmark_sceneId_fkey" FOREIGN KEY ("sceneId") REFERENCES "Scene" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "SceneBookmark_projectId_key" ON "SceneBookmark"("projectId");

-- CreateIndex
CREATE INDEX "SceneBookmark_sceneId_idx" ON "SceneBookmark"("sceneId");

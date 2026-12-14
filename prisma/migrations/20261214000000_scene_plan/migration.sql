-- 章・シーンのプロット：5W1H と人物の感情（JSON）を保存する列を追加する（列を足すだけ。既存のデータは変えない）
ALTER TABLE "Chapter" ADD COLUMN "plan" TEXT;
ALTER TABLE "Scene" ADD COLUMN "plan" TEXT;

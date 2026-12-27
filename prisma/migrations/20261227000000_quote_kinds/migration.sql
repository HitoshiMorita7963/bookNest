-- フレーズの分類（情景・心情など）：列を足すだけ。既存のデータは変えない
ALTER TABLE "Quote" ADD COLUMN "kinds" TEXT NOT NULL DEFAULT '';

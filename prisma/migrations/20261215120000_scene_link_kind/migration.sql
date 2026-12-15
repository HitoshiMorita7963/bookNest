-- 同じ2つのシーンの間に、種類の違うつながりを何本でも引けるようにする
-- 索引（重複の禁止）を取り替えるだけ。既存のつながりは変えない・消さない
-- 先に新しい索引を作る（今の (fromId, toId) が重複しないので、必ず作れる）
CREATE UNIQUE INDEX IF NOT EXISTS "SceneLink_fromId_toId_kind_key" ON "SceneLink"("fromId", "toId", "kind");

-- DropIndex
DROP INDEX IF EXISTS "SceneLink_fromId_toId_key";

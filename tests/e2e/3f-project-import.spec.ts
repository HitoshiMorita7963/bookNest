import { expect, test } from "@playwright/test";

test("テキストから作品を作り、今の作品に追加で取り込む", async ({ page }) => {
  await page.goto("/creative/projects/new");
  await page.getByRole("link", { name: /テキストから取り込んで作る/ }).click();
  await page.getByRole("button", { name: "見本を入れる" }).click();
  // タイトルを変えて、ほかのテストの作品と区別する
  const box = page.getByLabel("取り込むテキスト");
  await box.fill((await box.inputValue()).replace("タイトル：灯台の物語", "タイトル：取り込んだ物語"));
  await page.getByRole("button", { name: "確認する" }).click();
  const check = page.getByRole("region", { name: "取り込む内容の確認" });
  await expect(check).toContainText("取り込めます");
  await expect(check).toContainText("人物：新しく 2");
  await page.getByRole("button", { name: "取り込む", exact: true }).click();
  await expect(page).toHaveURL(/\/creative\/projects\/c[a-z0-9]+$/);
  await expect(page.getByRole("heading", { name: /取り込んだ物語/ })).toBeVisible();

  // 今の作品へ：誤りがあると取り込めない → 直すと取り込める
  await page.getByRole("link", { name: "データを取り込む" }).click();
  await box.fill("# 本文\n## 第1章　嵐の夜\n### 翌朝\nつながり：\n- 原因 → ないシーン");
  await page.getByRole("button", { name: "確認する" }).click();
  await expect(check).toContainText("5行目：つながりの先のシーン「ないシーン」が見つかりません");
  await expect(page.getByRole("button", { name: "取り込む", exact: true })).toBeDisabled();
  await box.fill("# 本文\n## 第1章　嵐の夜\n### 翌朝\n何を：港に漂着物\nつながり：\n- 原因 → 灯台にて");
  await page.getByRole("button", { name: "確認する" }).click();
  await expect(check).toContainText("章：更新 1");
  await expect(check).toContainText("シーン：新しく 1");
  await page.getByRole("button", { name: "取り込む", exact: true }).click();
  await expect(page).toHaveURL(/\/creative\/projects\/c[a-z0-9]+$/);

  await page.getByRole("link", { name: /プロット/ }).first().click();
  const map = page.getByRole("img", { name: "シーンのつながりのマップ" });
  await expect(map.getByRole("button", { name: "2. 翌朝" })).toBeVisible();
});

import { expect, test, type Page } from "@playwright/test";

/** 本・知識・創作メモ：見るのも編集するのも同じ画面（?edit=1）。「更新する」は画面の一番下、保存すると同じ画面の表示に戻る */

async function openEdit(page: Page, url: string, menu: string) {
  await page.getByRole("button", { name: menu }).click();
  await page.getByRole("menuitem", { name: "編集" }).click();
  await expect(page).toHaveURL(`${url}?edit=1`);
}

/** 「更新する」が、つながりの欄（創作への利用など）より下にある */
async function expectSubmitBelow(page: Page, region: string) {
  const [submit, section] = await Promise.all([page.getByRole("button", { name: "更新する" }).boundingBox(), page.getByRole("region", { name: region }).boundingBox()]);
  expect(submit!.y).toBeGreaterThan(section!.y);
}

test("本：本の画面の中で編集し、更新すると同じ画面の表示に戻る", async ({ page }) => {
  await page.goto("/books/new?mode=manual");
  await page.getByLabel("タイトル *").fill("その場で編集する本");
  await page.getByRole("button", { name: "本棚に追加" }).click();
  await expect(page).toHaveURL(/\/books\/c[a-z0-9]+$/);
  const url = page.url();

  // 以前の編集画面の URL は転送される。キャンセルで表示に戻る
  await page.goto(`${url}/edit`);
  await expect(page).toHaveURL(`${url}?edit=1`);
  await page.getByRole("link", { name: "キャンセル" }).click();
  await expect(page).toHaveURL(url);

  await openEdit(page, url, "その他の操作");
  await expect(page.getByRole("heading", { name: "本を編集" })).toBeVisible();
  // 状態をその場で変えるボタンは、編集中は出さない（フォームの「ステータス」で変える）
  await expect(page.getByRole("button", { name: "読み始める" })).toHaveCount(0);
  // フレーズ・知識・創作への利用は、編集中も同じ画面にある
  await expect(page.getByText("保存したフレーズ")).toBeVisible();
  // 別の画面に移るボタンは、入力中の内容が消えるので編集中は出さない
  await expect(page.getByRole("link", { name: "フレーズを保存" })).toHaveCount(0);
  await expectSubmitBelow(page, "創作への利用");

  await page.getByLabel("タイトル *").fill("その場で編集した本");
  await page.getByRole("button", { name: "更新する" }).click();
  await expect(page).toHaveURL(url);
  await expect(page.getByRole("heading", { name: "その場で編集した本" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "読み始める" })).toBeVisible();
  await expect(page.getByRole("link", { name: "フレーズを保存" })).toBeVisible();
});

test("知識：知識の画面の中で編集し、更新すると同じ画面の表示に戻る", async ({ page }) => {
  await page.goto("/knowledge/new");
  await page.getByLabel("タイトル（得た知識・考え方）").fill("その場で編集する知識");
  await page.getByRole("button", { name: "保存する" }).click();
  await expect(page).toHaveURL(/\/knowledge\/c[a-z0-9]+$/);
  const url = page.url();

  await page.goto(`${url}/edit`);
  await expect(page).toHaveURL(`${url}?edit=1`);
  await expect(page.getByRole("heading", { name: "知識ノートを編集" })).toBeVisible();
  // 元になったフレーズは編集のフォームで選ぶので、その場で追加するボタンは出さない
  await expect(page.getByRole("button", { name: "フレーズを追加" })).toHaveCount(0);
  await expectSubmitBelow(page, "創作への利用");

  await page.getByLabel("内容").fill("編集画面に移らずに書き足した");
  await page.getByRole("button", { name: "更新する" }).click();
  await expect(page).toHaveURL(url);
  await expect(page.getByText("編集画面に移らずに書き足した")).toBeVisible();
  await expect(page.getByRole("button", { name: "フレーズを追加" })).toBeVisible();
});

test("創作メモ：創作メモの画面の中で編集し、更新すると同じ画面の表示に戻る", async ({ page }) => {
  await page.goto("/creative/notes/new");
  await page.getByLabel("本文").fill("その場で編集するメモ");
  await page.getByRole("button", { name: "保存する" }).click();
  await expect(page).toHaveURL(/\/creative\/notes\/c[a-z0-9]+$/);
  const url = page.url();

  await openEdit(page, url, "創作メモの操作");
  await expect(page.getByRole("heading", { name: "創作メモを編集" })).toBeVisible();
  // 状態をその場で変える切り替えは、編集中は出さない（フォームの「ステータス」で変える）
  await expect(page.getByRole("radiogroup", { name: "ステータス" })).toHaveCount(0);
  await expect(page.getByText("このメモを使っている作品")).toBeVisible();
  const [submit, used] = await Promise.all([page.getByRole("button", { name: "更新する" }).boundingBox(), page.getByText("このメモを使っている作品").boundingBox()]);
  expect(submit!.y).toBeGreaterThan(used!.y);

  await page.getByLabel("タイトル").fill("その場で編集したメモ");
  await page.getByRole("button", { name: "更新する" }).click();
  await expect(page).toHaveURL(url);
  await expect(page.getByRole("heading", { name: "その場で編集したメモ" })).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "ステータス" })).toBeVisible();
});

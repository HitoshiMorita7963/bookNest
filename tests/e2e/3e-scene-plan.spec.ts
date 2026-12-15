import { expect, test, type Page } from "@playwright/test";

/** プロットタブ：章・シーンごとに 5W1H と人物の感情の流れ（1つの段階に複数の感情・変化をいくつでも）を書く。入力すると自動で保存される */

async function submitSheet(page: Page, fields: Record<string, string>) {
  const dialog = page.getByRole("dialog");
  for (const [label, value] of Object.entries(fields)) await dialog.getByLabel(label, { exact: true }).fill(value);
  await dialog.getByRole("button", { name: "追加する" }).click();
  await expect(dialog).toHaveCount(0);
}
/** 開いたプロットの入力欄（入力できる状態になるまで待つ） */
async function openPlan(page: Page, title: string) {
  await page.getByRole("button", { name: `「${title}」のプロットを書く` }).click();
  const plot = page.getByRole("region", { name: `「${title}」のプロット` });
  await expect(plot.and(page.locator("[data-ready]"))).toBeVisible();
  return plot;
}
const saved = (page: Page) => expect(page.getByRole("status", { name: "プロット：保存済み" })).toBeVisible();

test("プロットタブで章・シーンの 5W1H と人物の感情を書くと自動で保存され、次のシーンに感情が引き継がれる", async ({ page }) => {
  await page.goto("/creative/projects/new");
  await page.getByLabel("作品タイトル *").fill("嵐の灯台");
  await page.getByRole("button", { name: "作品を作る" }).click();
  await expect(page).toHaveURL(/\/creative\/projects\/c[a-z0-9]+$/);
  const top = page.url();

  await page.goto(`${top}/characters`);
  for (const name of ["ハル", "ミオ"]) {
    await page.getByRole("button", { name: "人物" }).click();
    await submitSheet(page, { "名前 *": name });
  }

  // プロットタブから章とシーンを追加できる
  await page.goto(`${top}/plots?view=list`);
  const board = page.getByRole("region", { name: "章・シーンのプロット" });
  await board.getByRole("button", { name: "章", exact: true }).click();
  await submitSheet(page, { "章タイトル *": "第1章" });
  for (const name of ["嵐の夜", "翌朝"]) {
    await board.getByRole("button", { name: "シーン", exact: true }).click();
    await submitSheet(page, { "シーン名 *": name });
    await expect(board.getByRole("heading", { name })).toBeVisible();
  }
  await expect(page).toHaveURL(`${top}/plots?view=list`);

  const plot = await openPlan(page, "嵐の夜");
  await plot.getByLabel("何を（出来事）").fill("ハルが灯台に登る");
  await plot.getByRole("group", { name: "いつの候補" }).getByRole("button", { name: "夜", exact: true }).click();
  await expect(plot.getByRole("textbox", { name: "いつ" })).toHaveValue("夜");
  await plot.getByLabel("どこで", { exact: true }).fill("岬の灯台");
  await plot.getByLabel("なぜ（目的・動機）").fill("父との約束");
  await plot.getByLabel("どのように（手段・展開）").fill("手回しの発電機");

  // 誰が：人物をタップすると、その人物の感情の欄が出る
  await plot.getByRole("button", { name: "ハル", exact: true }).click();
  const hal = plot.getByRole("group", { name: "ハルの感情" });
  const beat1 = hal.getByRole("group", { name: "ハルの段階1" });
  await beat1.getByRole("button", { name: "ハルの段階1の感情を選ぶ" }).click();
  await beat1.getByRole("button", { name: "不安", exact: true }).click();
  await beat1.getByRole("button", { name: "焦り", exact: true }).click();
  // 変化を追加：2つめの段階。一覧にない感情も入力できる
  await hal.getByRole("button", { name: "変化を追加" }).click();
  const beat2 = hal.getByRole("group", { name: "ハルの段階2" });
  await beat2.getByRole("button", { name: "ハルの段階2の感情を選ぶ" }).click();
  await beat2.getByRole("button", { name: "決意", exact: true }).click();
  await hal.getByLabel("ハルの段階2にほかの感情を追加").fill("ひそかな高揚");
  await hal.getByLabel("ハルの段階2にほかの感情を追加").press("Enter");
  await hal.getByLabel("ハルの段階2のきっかけ・様子").fill("灯りが消えたのを見て");
  await saved(page);

  // 閉じると、書いた内容が一覧で見える
  await page.getByRole("button", { name: "「嵐の夜」のプロットを閉じる" }).first().click();
  const flow = board.getByRole("list", { name: "人物の感情の流れ" });
  await expect(flow).toContainText("不安・焦り");
  await expect(flow).toContainText("決意・ひそかな高揚");
  await expect(board.getByText("岬の灯台")).toBeVisible();

  // 開き直しても残っている
  await page.reload();
  await expect(board.getByText("ハルが灯台に登る")).toBeVisible();
  const again = await openPlan(page, "嵐の夜");
  await expect(again.getByLabel("どこで", { exact: true })).toHaveValue("岬の灯台");
  await expect(again.getByRole("button", { name: "ハル", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(again.getByLabel("ハルの段階2のきっかけ・様子")).toHaveValue("灯りが消えたのを見て");

  // 次のシーン：ハルを選ぶと、前のシーンの終わりの感情から始まる。場所は候補に出る
  const next = await openPlan(page, "翌朝");
  await expect(next.getByRole("group", { name: "どこでの候補" }).getByRole("button", { name: "岬の灯台" })).toBeVisible();
  await next.getByRole("button", { name: "ハル", exact: true }).click();
  await expect(next.getByRole("group", { name: "ハルの段階1" })).toContainText("決意");
  await expect(next.getByRole("group", { name: "ハルの段階1" })).toContainText("ひそかな高揚");
  await saved(page);
});

test("プロットのマップ：シーン同士をつなげ、プロットと本文を行き来できる", async ({ page }) => {
  await page.goto("/creative/projects/new");
  await page.getByLabel("作品タイトル *").fill("糸の物語");
  await page.getByRole("button", { name: "作品を作る" }).click();
  await expect(page).toHaveURL(/\/creative\/projects\/c[a-z0-9]+$/);
  const top = page.url();

  // タブの名前は「本文」
  await expect(page.getByRole("navigation", { name: "作品のメニュー" }).getByRole("link", { name: "📖 本文" })).toBeVisible();

  await page.goto(`${top}/plots?view=list`);
  const board = page.getByRole("region", { name: "章・シーンのプロット" });
  await board.getByRole("button", { name: "章", exact: true }).click();
  await submitSheet(page, { "章タイトル *": "第1章" });
  for (const name of ["鍵を拾う", "嵐", "扉が開く"]) {
    await board.getByRole("button", { name: "シーン", exact: true }).click();
    await submitSheet(page, { "シーン名 *": name });
    await expect(board.getByRole("heading", { name })).toBeVisible();
  }

  // マップ：本文の順番に並ぶ。シーンを選んで、離れたシーンとつなげる
  await board.getByRole("link", { name: "🗺 マップ" }).click();
  await expect(page).toHaveURL(`${top}/plots`);
  const map = page.getByRole("group", { name: "シーンのつながりのマップ" });
  await expect(map.getByRole("button", { name: "3. 扉が開く", exact: true })).toBeVisible();
  await map.getByRole("button", { name: "1. 鍵を拾う", exact: true }).click();
  const panel = page.getByRole("region", { name: "「鍵を拾う」のつながり" });
  await panel.getByRole("button", { name: "ほかのシーンとつなげる" }).click();
  await panel.getByLabel("つなげる先（マップでタップしても選べます）").selectOption({ label: "3. 扉が開く（第1章）" });
  await panel.getByRole("radio", { name: "伏線 → 回収" }).click();
  await panel.getByLabel("つながりのメモ").fill("古い鍵");
  await panel.getByRole("button", { name: "つなげる", exact: true }).click();
  await expect(page.getByText("シーンをつなげました")).toBeVisible();
  await expect(panel.getByRole("listitem")).toContainText("3. 扉が開く");
  await expect(panel.getByRole("listitem")).toContainText("伏線 → 回収：古い鍵");

  // 同じ相手へ、種類の違うつながりも足せる（別の線になる）
  await panel.getByRole("button", { name: "ほかのシーンとつなげる" }).click();
  await panel.getByLabel("つなげる先（マップでタップしても選べます）").selectOption({ label: "3. 扉が開く（第1章）" });
  await panel.getByRole("radio", { name: "対比" }).click();
  await panel.getByRole("button", { name: "つなげる", exact: true }).click();
  await expect(panel.getByRole("listitem")).toHaveCount(2);

  // つながるシーンだけを並べる（間の「嵐」は隠れる）
  await page.getByRole("button", { name: "つながる1シーンだけ並べて見る" }).click();
  await expect(map.getByRole("button", { name: "2. 嵐", exact: true })).toHaveCount(0);
  await expect(map.getByRole("button", { name: "3. 扉が開く", exact: true })).toContainText("対比");
  await page.getByRole("button", { name: "すべてのシーンを表示" }).click();
  await expect(map.getByRole("button", { name: "2. 嵐", exact: true })).toBeVisible();
  // 種類で絞る
  await page.getByRole("group", { name: "見るつながりの種類" }).getByRole("button", { name: /伏線/ }).click();
  await expect(map.getByRole("button", { name: "3. 扉が開く", exact: true })).not.toContainText("対比");
  await panel.getByRole("button", { name: "「扉が開く」とのつながり（対比）を外す" }).click();
  await expect(panel.getByRole("listitem")).toHaveCount(1);

  // 開き直しても残っている。つなげた先のシーンからも見える
  await page.reload();
  await map.getByRole("button", { name: "3. 扉が開く", exact: true }).click();
  const panel3 = page.getByRole("region", { name: "「扉が開く」のつながり" });
  await expect(panel3.getByRole("listitem")).toContainText("1. 鍵を拾う");

  // プロットへ：そのシーンが開いた状態で表示される
  await panel3.getByRole("link", { name: "プロットを書く" }).click();
  await expect(page).toHaveURL(/view=list&open=/);
  await expect(page.getByRole("region", { name: "「扉が開く」のプロット" })).toBeVisible();

  // 本文へ → 執筆画面からこのシーンのプロットを見られる
  await page.getByRole("link", { name: "本文を書く" }).last().click();
  await expect(page).toHaveURL(/\/write\/c[a-z0-9]+$/);
  await page.getByRole("button", { name: "このシーンのプロット" }).click();
  await expect(page.getByRole("region", { name: "このシーンのプロット" })).toBeVisible();

  // 外す
  await page.goto(`${top}/plots`);
  await map.getByRole("button", { name: "1. 鍵を拾う", exact: true }).click();
  await panel.getByRole("button", { name: /「扉が開く」とのつながり（.+）を外す/ }).click();
  await expect(panel.getByRole("listitem")).toHaveCount(0);
});

test("プロットタブで章・シーンの名前を編集し、削除できる（マップからも）", async ({ page }) => {
  await page.goto("/creative/projects/new");
  await page.getByLabel("作品タイトル *").fill("編集する物語");
  await page.getByRole("button", { name: "作品を作る" }).click();
  await expect(page).toHaveURL(/\/creative\/projects\/c[a-z0-9]+$/);
  const top = page.url();

  await page.goto(`${top}/plots?view=list`);
  const board = page.getByRole("region", { name: "章・シーンのプロット" });
  await board.getByRole("button", { name: "章", exact: true }).click();
  await submitSheet(page, { "章タイトル *": "序章" });
  for (const name of ["はじまり", "消すシーン", "地図で消すシーン"]) {
    await board.getByRole("button", { name: "シーン", exact: true }).click();
    await submitSheet(page, { "シーン名 *": name });
    await expect(board.getByRole("heading", { name })).toBeVisible();
  }

  // 章の名前を変える
  await board.getByRole("group", { name: "「序章」の操作" }).getByRole("button", { name: "章を編集" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("章タイトル *").fill("第1章　はじまりの朝");
  await dialog.getByRole("button", { name: "保存する" }).click();
  await expect(board.getByRole("heading", { name: "📖 第1章　はじまりの朝" })).toBeVisible();

  // シーンの名前と状態を変える
  await board.getByRole("group", { name: "「はじまり」の操作" }).getByRole("button", { name: "シーンを編集" }).click();
  await dialog.getByLabel("シーン名 *").fill("灯台の朝");
  await dialog.getByLabel("状態").selectOption({ label: "初稿" });
  await dialog.getByRole("button", { name: "保存する" }).click();
  await expect(board.getByRole("heading", { name: "灯台の朝" })).toBeVisible();

  // シーンを削除する（中身も消えることを伝える）
  await board.getByRole("group", { name: "「消すシーン」の操作" }).getByRole("button", { name: "シーン「消すシーン」を削除" }).click();
  await expect(page.getByRole("dialog")).toContainText("本文・プロット");
  await page.getByRole("dialog").getByRole("button", { name: "削除する" }).click();
  await expect(board.getByRole("heading", { name: "消すシーン" })).toHaveCount(0);

  // マップからも編集・削除できる
  await board.getByRole("link", { name: "🗺 マップ" }).click();
  const map = page.getByRole("group", { name: "シーンのつながりのマップ" });
  await map.getByRole("button", { name: "2. 地図で消すシーン", exact: true }).click();
  const panel = page.getByRole("region", { name: "「地図で消すシーン」のつながり" });
  await panel.getByRole("button", { name: "シーン「地図で消すシーン」を削除" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "削除する" }).click();
  await expect(map.getByRole("button", { name: /地図で消すシーン/ })).toHaveCount(0);
  await expect(map.getByRole("button", { name: "1. 灯台の朝", exact: true })).toBeVisible();

  // 章を削除する
  await page.goto(`${top}/plots?view=list`);
  await board.getByRole("group", { name: "「第1章　はじまりの朝」の操作" }).getByRole("button", { name: /を削除$/ }).click();
  await expect(page.getByRole("dialog")).toContainText("この章のシーン");
  await page.getByRole("dialog").getByRole("button", { name: "削除する" }).click();
  await expect(page.getByText("まだ章がありません")).toBeVisible();
});

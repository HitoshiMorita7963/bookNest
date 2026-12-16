import { expect, test } from "@playwright/test";
import ExcelJS from "exceljs";

/** プロットタブ：Excel・CSV の表（1行＝1シーン）から章・シーンのプロットを取り込み、マップ・5W1H に反映する */

const HEAD = "章,シーン,状態,何を,いつ,どこで,誰が,なぜ,どのように,感情,つながり";

test("CSV からプロットを取り込み、マップと 5W1H に反映される", async ({ page }) => {
  await page.goto("/creative/projects/new");
  await page.getByLabel("作品タイトル *").fill("表から作る物語");
  await page.getByRole("button", { name: "作品を作る" }).click();
  await expect(page).toHaveURL(/\/creative\/projects\/c[a-z0-9]+$/);
  const top = page.url();
  await page.goto(`${top}/plots`);

  const open = () => page.getByRole("button", { name: "Excel・CSV から取り込む" }).click();
  const dialog = page.getByRole("dialog");
  const check = dialog.getByRole("region", { name: "取り込む内容の確認" });
  const upload = (csv: string) => dialog.getByLabel("取り込むファイル").setInputFiles({ name: "plot.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });

  // つながりの先がなくても、知らせるだけで取り込める
  await open();
  await upload(`${HEAD}\n第1章,灯台にて,,,,,,,,,回想 → ないシーン\n`);
  await expect(check).toContainText("2行目：つながりの先のシーン「ないシーン」が見つからないので飛ばします");
  await expect(dialog.getByRole("button", { name: "取り込む", exact: true })).toBeEnabled();

  // 章がわからない行があると取り込めない
  await upload(`${HEAD}\n,灯台にて\n`);
  await expect(check).toContainText("2行目：章が空です");
  await expect(dialog.getByRole("button", { name: "取り込む", exact: true })).toBeDisabled();

  // 直して選び直す
  await upload(
    `${HEAD}\n第1章,,,嵐の夜の章\n第1章,灯台にて,初稿,灯りをともす,嵐の夜,岬の灯台,ハル,約束,,"ハル：不安・焦り → 決意（灯りが消えて）","伏線 → 旅立ち：父の鍵"\n第2章,旅立ち,構想,町を出る\n`,
  );
  await expect(check).toContainText("取り込めます");
  await expect(check).toContainText("章：新しく 2");
  await expect(check).toContainText("シーン：新しく 2");
  await expect(check).toContainText("つながり：1");
  await dialog.getByRole("button", { name: "取り込む", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // マップ：シーンが並び、つながりができている
  const map = page.getByRole("group", { name: "シーンのつながりのマップ" });
  await expect(map.getByRole("button", { name: "1. 灯台にて", exact: true })).toBeVisible();
  await expect(map.getByRole("button", { name: "2. 旅立ち", exact: true })).toBeVisible();
  await map.getByRole("button", { name: "1. 灯台にて", exact: true }).click();
  await expect(page.getByRole("region", { name: "「灯台にて」のつながり" })).toContainText("旅立ち");

  // 5W1H・感情
  await page.getByRole("link", { name: "📝 5W1H・感情" }).click();
  const board = page.getByRole("region", { name: "章・シーンのプロット" });
  await expect(board).toContainText("嵐の夜の章");
  await expect(board).toContainText("灯りをともす");
  await expect(board).toContainText("岬の灯台");
  await expect(board).toContainText("決意");

  // Excel：「プロット」と「メインイベント」（全体の流れ）だけを、まとめて取り込む
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet("メインイベント").addRows([["No", "章", "イベント", "起きること", "開示", "狙い（読者にどう思わせるか）"], [1, "第1章", "灯りが消える", "嵐で停電する", "鍵は父のもの", "不安にさせる"]]);
  wb.addWorksheet("プロット").addRows([HEAD.split(","), ["第2章", "港の朝"]]);
  wb.addWorksheet("下書き").addRows([HEAD.split(","), ["第9章", "読まないシーン"]]);
  await open();
  await dialog.getByLabel("取り込むファイル").setInputFiles({ name: "plot.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await wb.xlsx.writeBuffer()) });
  await expect(check).toContainText("読むシート：プロット、メインイベント／読まないシート：下書き");
  await expect(check).toContainText("全体の流れ：新しく 1");
  await dialog.getByRole("button", { name: "取り込む", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(board).toContainText("港の朝");
  await expect(page.getByText("読まないシーン")).toHaveCount(0);
  const flow = page.getByRole("region", { name: "全体の流れ" });
  for (const t of ["灯りが消える", "嵐で停電する", "鍵は父のもの", "不安にさせる"]) await expect(flow).toContainText(t);

  // 書き出しのリンク
  const dl = page.waitForEvent("download");
  await page.getByRole("link", { name: "Excel に書き出す" }).click();
  expect((await dl).suggestedFilename()).toMatch(/プロット.*\.xlsx$/);
});

import { expect, test, type Page } from "@playwright/test";

/** 執筆：作品トップの目次 → 執筆画面（自動保存・記法ボタン・プレビュー・前後のシーン）→ 続きを書く */

async function submitSheet(page: Page, fields: Record<string, string>) {
  const dialog = page.getByRole("dialog");
  for (const [label, value] of Object.entries(fields)) await dialog.getByLabel(label, { exact: true }).fill(value);
  await dialog.getByRole("button", { name: "追加する" }).click();
  await expect(dialog).toHaveCount(0);
}
const toc = (page: Page) => page.getByRole("list", { name: "目次" });
const chapterItem = (page: Page, title: string) => toc(page).locator(":scope > li").filter({ hasText: title });
const saved = (page: Page) => expect(page.getByRole("status", { name: "本文：保存済み" })).toBeVisible();

test("執筆画面：目次からシーンを書き、自動保存して、続きを書く", async ({ page }) => {
  await page.goto("/creative/projects/new");
  await page.getByLabel("作品タイトル *").fill("夜明けの灯台");
  await page.getByRole("button", { name: "作品を作る" }).click();
  await expect(page).toHaveURL(/\/creative\/projects\/c[a-z0-9]+$/);
  const top = page.url();

  // 概要は入口。目次は出さず、「本文」のカードから目次へ移る
  await expect(toc(page)).toHaveCount(0);
  await page.getByRole("region", { name: "執筆" }).getByRole("link", { name: /本文/ }).click();
  await expect(page).toHaveURL(`${top}/chapters`);

  // 章を作り、章の「＋ シーン」から追加すると執筆画面が開く
  await page.getByRole("button", { name: "章", exact: true }).click();
  await submitSheet(page, { "章タイトル *": "第1章　灯り" });
  await chapterItem(page, "第1章　灯り").getByRole("button", { name: "シーン" }).click();
  await submitSheet(page, { "シーン名 *": "夜の見張り" });
  await expect(page).toHaveURL(/\/write\/c[a-z0-9]+$/);
  await expect(page.getByRole("heading", { name: "夜の見張り" })).toBeVisible();

  // 書くと自動で保存され、文字数が出る
  const body = page.getByRole("textbox", { name: "本文" });
  await body.fill("　灯台の灯りが、海を照らしていた。");
  await saved(page);
  await expect(page.getByLabel("文字数")).toContainText("16字");

  // ページの形を選ぶと、そのページ数になる（再読み込みしても覚えている）
  await body.fill("あ".repeat(800));
  await saved(page);
  const pages = page.getByLabel("ページ数");
  await expect(pages).toContainText("このシーン 0.5ページ");
  await page.getByLabel("ページの形").selectOption("40x30");
  await expect(pages).toContainText("このシーン 0.7ページ");
  await page.getByLabel("ページの形").selectOption("20x20");
  await expect(pages).toContainText("このシーン 2.0枚 全体 2.0枚");
  await expect.poll(async () => (await page.context().cookies()).find((c) => c.name === "booknest-page-format")?.value).toBe("20x20");
  await page.reload();
  await expect(pages).toContainText("このシーン 2.0枚");
  await body.fill("　灯台の灯りが、海を照らしていた。");
  await saved(page);

  // 校正：アプリ内のチェックが出て、押すと本文のその場所を選ぶ。AI が未設定なら AI の校正は使えない
  await body.fill("　静かな夜だった。彼は静かに窓を開けた。");
  await saved(page);
  await page.getByRole("button", { name: "校正", exact: true }).click();
  const proof = page.getByRole("region", { name: "校正" });
  await expect(proof).toContainText("AIの校正（誤字・脱字・文法・比喩）は使えません");
  await proof.getByRole("list", { name: "アプリ内のチェック" }).getByRole("button", { name: /「静か」が近くでくり返されています/ }).click();
  await expect.poll(() => body.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe("静か");
  await proof.getByRole("button", { name: "校正パネルを閉じる" }).click();
  await expect(proof).toHaveCount(0);
  await body.fill("　灯台の灯りが、海を照らしていた。");
  await saved(page);

  // 記法ボタン：選んだ語にルビを振る（カーソルは《》の中）
  await body.evaluate((el: HTMLTextAreaElement) => {
    const i = el.value.indexOf("灯台");
    el.setSelectionRange(i, i + 2);
  });
  await page.getByRole("button", { name: "ルビ" }).click();
  await page.keyboard.type("とうだい");
  await expect(body).toHaveValue("　|灯台《とうだい》の灯りが、海を照らしていた。");
  await saved(page);

  // 『』：選んだ語を囲む。囲んだら元に戻して続ける
  await body.evaluate((el: HTMLTextAreaElement) => {
    const i = el.value.indexOf("海");
    el.setSelectionRange(i, i + 1);
  });
  await page.getByRole("button", { name: "『』" }).click();
  await expect(body).toHaveValue("　|灯台《とうだい》の灯りが、『海』を照らしていた。");
  await body.fill("　|灯台《とうだい》の灯りが、海を照らしていた。");
  await saved(page);

  // 再読み込みしても残っている
  await page.reload();
  await expect(page.getByRole("textbox", { name: "本文" })).toHaveValue("　|灯台《とうだい》の灯りが、海を照らしていた。");

  // AI：カーソル位置なら「続きを書く」、文を選んでいれば「書き直す」。この環境では AI が未設定なので、使えない理由と設定への案内が出る
  await page.getByRole("button", { name: "AI" }).click();
  const panel = page.getByRole("region", { name: "AIで続きを書く" });
  await expect(panel).toContainText("AIは使えません");
  await expect(panel.getByRole("link", { name: "設定" })).toHaveAttribute("href", "/settings");
  await panel.getByRole("button", { name: "AIパネルを閉じる" }).click();
  await expect(panel).toHaveCount(0);
  await page.getByRole("textbox", { name: "本文" }).evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(1, 5));
  await page.getByRole("button", { name: "AI" }).click();
  await expect(page.getByRole("region", { name: "AIで書き直す" })).toContainText("選んだ文を書き直す（4字）");
  await page.getByRole("button", { name: "AIパネルを閉じる" }).click();

  // プレビューではルビになる
  await page.getByRole("button", { name: "プレビュー" }).click();
  await expect(page.getByRole("article", { name: "プレビュー" }).locator("ruby rt")).toHaveText("とうだい");
  await page.getByRole("button", { name: "書く" }).click();

  // 状態を変える
  await page.getByLabel("シーンの状態").selectOption({ label: "初稿" });
  await expect(page.getByLabel("シーンの状態")).toHaveValue("DRAFT");

  // 目次へ戻ると、文字数と状態が反映されている
  await page.getByRole("button", { name: "目次へ戻る" }).click();
  await expect(page).toHaveURL(`${top}/chapters`);
  await expect(toc(page).getByRole("link", { name: /夜の見張りを書く/ })).toContainText("16字");
  await expect(toc(page).getByRole("link", { name: /夜の見張りを書く/ })).toContainText("初稿");

  // 2つ目のシーン → 前後のシーンへ移動できる
  await chapterItem(page, "第1章　灯り").getByRole("button", { name: "シーン" }).click();
  await submitSheet(page, { "シーン名 *": "嵐の前" });
  await expect(page.getByRole("heading", { name: "嵐の前" })).toBeVisible();
  await page.getByRole("textbox", { name: "本文" }).fill("　風が変わった。");
  await page.getByRole("button", { name: "前のシーン：夜の見張り" }).click();
  await expect(page.getByRole("heading", { name: "夜の見張り" })).toBeVisible();
  await page.getByRole("button", { name: "次のシーン：嵐の前" }).click();
  // 移動する前に保存されている
  await expect(page.getByRole("textbox", { name: "本文" })).toHaveValue("　風が変わった。");

  // 概要の「続きを書く」は、最後に書いたシーンを開く。概要には文字数と状態の内訳が出る
  await page.goto(top);
  await expect(page.getByRole("region", { name: "執筆" })).toContainText("1章・2シーン（本文あり 2）");
  await expect(page.getByRole("list", { name: "シーンの状態" })).toContainText("初稿");
  await expect(page.getByRole("link", { name: /続きを書く/ })).toContainText("嵐の前");
  await page.getByRole("link", { name: /続きを書く/ }).click();
  await expect(page.getByRole("heading", { name: "嵐の前" })).toBeVisible();
});

test("書いた字数：打った字は数え、貼り付け・元に戻す・削った分は数えない", async ({ page }) => {
  const written = async () => {
    await page.goto("/stats?period=month");
    const tile = page.locator("div", { has: page.getByText("書いた字数", { exact: true }) }).last();
    return Number(/書いた字数\s*([\d,]+)/.exec(await tile.innerText())![1].replace(/,/g, ""));
  };
  await page.goto("/creative/projects/new");
  await page.getByLabel("作品タイトル *").fill("字数の確認");
  await page.getByRole("button", { name: "作品を作る" }).click();
  await expect(page).toHaveURL(/\/creative\/projects\/c[a-z0-9]+$/);
  await page.goto(`${page.url()}/chapters`);
  await page.getByRole("button", { name: "章", exact: true }).click();
  await submitSheet(page, { "章タイトル *": "一" });
  await chapterItem(page, "一").getByRole("button", { name: "シーン" }).click();
  await submitSheet(page, { "シーン名 *": "港" });
  await expect(page).toHaveURL(/\/write\/c[a-z0-9]+$/);
  const scene = page.url();
  const before = await written();

  await page.goto(scene);
  const body = page.getByRole("textbox", { name: "本文" });
  await body.pressSequentially("朝の港に船が着いた。"); // 10字
  await saved(page);
  // 切り取って保存したあとに貼り付ける（文の移動）。続けてもう一度貼り、少し打つ
  await body.press("ControlOrMeta+a");
  await body.press("ControlOrMeta+x");
  await expect(body).toHaveValue("");
  await saved(page);
  await body.press("ControlOrMeta+v");
  await body.press("ControlOrMeta+v");
  await body.pressSequentially("夜。"); // 2字
  await expect(body).toHaveValue("朝の港に船が着いた。朝の港に船が着いた。夜。");
  await saved(page);
  // 全部消して保存し、元に戻す
  await body.press("ControlOrMeta+a");
  await body.press("Delete");
  await saved(page);
  await body.press("ControlOrMeta+z");
  await expect(body).toHaveValue(/夜。$/);
  await saved(page);

  expect((await written()) - before).toBe(12);
});

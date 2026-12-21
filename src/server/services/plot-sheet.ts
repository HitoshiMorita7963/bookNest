/**
 * PlotSheetService：プロット（章・シーンの 5W1H・感情・つながり）と全体の流れを、Excel・CSV で書き出し・取り込む
 * - Excel は「プロット」（lib/plot-sheet.ts）と「メインイベント」（lib/flow-sheet.ts）のシートだけを読み、1回でまとめて保存する
 * - CSV はシートがないので、プロットの表として読む
 * - 同じ名前の章・（章の中の）シーンは、書いてあるセルだけ上書きする。表にない章・シーンは消さない
 * - 新しいシーンは、表で1つ上の行のシーンのすぐ後ろに入る（表の途中に行を足せば、その位置に入る）
 * - 「誰が」「感情」の人物は、作品の人物と名前で照らし合わせる。いない人物は名前のまま残す
 * - 章・シーンの名前がわからない行があれば何も保存しない。ほかの読めないところは、そこだけ飛ばして知らせる
 */
import type { Prisma } from "@prisma/client";
import ExcelJS from "exceljs";
import type { Db } from "@/lib/db";
import { AppError, NotFoundError } from "@/lib/errors";
import { isEmptyPlan, parsePlan, planSchema, type Plan } from "@/lib/plan";
import { SCENE_STATUS_LABEL, type SceneStatus } from "@/lib/constants";
import { PLOT_SHEET_COLUMNS, PLOT_SHEET_NAME, formatEmotionFlow, normTitle as norm, parseCsv, parsePlotRows, type ParsedPlotSheet, type SheetIssue, type SheetItem } from "@/lib/plot-sheet";
import { FLOW_NOTES_MAX, FLOW_SHEET_COLUMNS, FLOW_SHEET_NAME, composeFlowNotes, parseFlowNotes, parseFlowRows, type ParsedFlowSheet } from "@/lib/flow-sheet";
import type { SceneLinkKind } from "@/lib/scene-links";
import { saveSceneLink } from "./scene-map";
import type { Sheet } from "./workbook";

type Count = { created: number; updated: number };
/** sheet：どのシートの行か */
type Issue = SheetIssue & { sheet?: string };
export interface PlotFileResult extends Omit<PlotSheetResult, "errors" | "warnings"> {
  /** 全体の流れ */
  events: Count;
  /** 読んだシート・読まなかったシート（CSV は空） */
  sheets: string[];
  ignored: string[];
  errors: Issue[];
  warnings: Issue[];
}
export interface PlotSheetResult {
  chapters: Count;
  scenes: Count;
  links: number;
  /** 表の行番号つきの誤り。1つでもあれば保存しない */
  errors: SheetIssue[];
  /** そこだけ飛ばした・まとめたもの（取り込みは止めない） */
  warnings: SheetIssue[];
}

const ORDER = [{ position: "asc" as const }, { createdAt: "asc" as const }];
/** つながりのメモの上限（マップの入力欄と同じ） */
const LINK_NOTE_MAX = 200;
export const PLOT_FILE_MAX_BYTES = 5_000_000;

/* ---------------- ファイルを読む ---------------- */

/** CSV の文字コード：UTF-8 でなければ Shift_JIS（Excel の「CSV」で保存したもの） */
export function decodeText(buf: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("shift_jis").decode(buf);
  }
}

export function cellText(c: ExcelJS.Cell): string {
  const v = c.value;
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((t) => t.text).join("");
    if ("text" in v && typeof v.text === "string") return v.text;
    if ("result" in v) return v.result === undefined || v.result === null ? "" : String(v.result);
  }
  return String(v);
}

export interface PlotFileRows {
  /** 「プロット」シート（CSV は全体） */
  plot: string[][] | null;
  /** 「メインイベント」シート */
  flow: string[][] | null;
  sheets: string[];
  ignored: string[];
}

export function sheetRows(ws: ExcelJS.Worksheet): string[][] {
  const rows: string[][] = [];
  ws.eachRow({ includeEmpty: true }, (r, n) => {
    const cells: string[] = [];
    for (let i = 1; i <= ws.columnCount; i++) cells.push(cellText(r.getCell(i)));
    rows[n - 1] = cells;
  });
  return Array.from(rows, (r) => r ?? []);
}

/** Excel（.xlsx）・CSV を、セルの文字の表にする。Excel は決まった名前のシートだけを読む（どちらもなければ取り込まない） */
export async function readPlotFile(buf: Buffer, filename: string): Promise<PlotFileRows> {
  if (buf.length > PLOT_FILE_MAX_BYTES) throw new AppError("ファイルが大きすぎます（5MBまで）", "VALIDATION");
  const isZip = buf[0] === 0x50 && buf[1] === 0x4b;
  if (isZip || /\.xlsx$/i.test(filename)) {
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(buf as unknown as ArrayBuffer);
    } catch {
      throw new AppError("Excel ファイルを開けませんでした（.xlsx で保存してください）", "VALIDATION");
    }
    const find = (name: string) => wb.worksheets.find((w) => w.name === name) ?? null;
    const plot = find(PLOT_SHEET_NAME);
    const flow = find(FLOW_SHEET_NAME);
    if (!plot && !flow) {
      const names = wb.worksheets.slice(0, 5).map((w) => `「${w.name}」`).join("");
      throw new AppError(`「${PLOT_SHEET_NAME}」「${FLOW_SHEET_NAME}」という名前のシートがないので、取り込めません${names ? `（今のシート：${names}${wb.worksheets.length > 5 ? " など" : ""}）` : ""}`, "VALIDATION");
    }
    const names = wb.worksheets.map((w) => w.name);
    const used = [plot, flow].flatMap((w) => (w ? [w.name] : []));
    return { plot: plot && sheetRows(plot), flow: flow && sheetRows(flow), sheets: used, ignored: names.filter((n) => !used.includes(n)) };
  }
  if (/\.xls$/i.test(filename)) throw new AppError("古い Excel 形式（.xls）は読めません。.xlsx か CSV で保存してください", "VALIDATION");
  return { plot: parseCsv(decodeText(buf)), flow: null, sheets: [], ignored: [] };
}

/* ---------------- 書き出す ---------------- */

/** 今のプロットを表にする（書き出して、Excel で直して、また取り込める形） */
export async function plotSheets(db: Db, projectId: string): Promise<Sheet[]> {
  const [chapters, characters, links, plots] = await Promise.all([
    db.chapter.findMany({
      where: { projectId },
      orderBy: ORDER,
      select: { id: true, title: true, summary: true, plan: true, scenes: { orderBy: ORDER, select: { id: true, title: true, summary: true, plan: true, status: true } } },
    }),
    db.character.findMany({ where: { projectId }, select: { id: true, name: true } }),
    db.sceneLink.findMany({ where: { projectId }, orderBy: { createdAt: "asc" } }),
    db.plot.findMany({ where: { projectId }, orderBy: ORDER }),
  ]);
  const names = new Map(characters.map((c) => [c.id, c.name]));
  const titleCount = new Map<string, number>();
  for (const c of chapters) for (const s of c.scenes) titleCount.set(norm(s.title), (titleCount.get(norm(s.title)) ?? 0) + 1);
  const sceneRef = new Map(chapters.flatMap((c) => c.scenes.map((s) => [s.id, (titleCount.get(norm(s.title)) ?? 0) > 1 ? `${c.title} / ${s.title}` : s.title] as const)));

  const planCells = (p: Plan) => ({
    when: p.when,
    where: p.where,
    who: [...p.who.characterIds.map((id) => names.get(id)).filter(Boolean), ...(p.who.others ? [p.who.others] : [])].join("、"),
    why: p.why,
    how: p.how,
    emotions: p.emotions
      .map((e) => `${(e.characterId && names.get(e.characterId)) || e.name}：${formatEmotionFlow(e.beats)}`)
      .filter((l) => !l.startsWith("："))
      .join("\n"),
  });
  const rows: (string | null)[][] = [];
  const push = (v: Record<string, string | null | undefined>) => rows.push(PLOT_SHEET_COLUMNS.map((c) => v[c.key] || null));
  for (const c of chapters) {
    push({ chapter: c.title, summary: c.summary, ...planCells(parsePlan(c.plan)) });
    for (const s of c.scenes) {
      const out = links.filter((l) => l.fromId === s.id && sceneRef.has(l.toId));
      push({
        chapter: c.title,
        scene: s.title,
        status: SCENE_STATUS_LABEL[s.status as SceneStatus] ?? s.status,
        summary: s.summary,
        ...planCells(parsePlan(s.plan)),
        links: out.map((l) => `${l.kind} → ${sceneRef.get(l.toId)}${l.note ? `：${l.note}` : ""}`).join("\n"),
      });
    }
  }
  return [
    {
      name: FLOW_SHEET_NAME,
      headers: FLOW_SHEET_COLUMNS.map((c) => c.header),
      widths: FLOW_SHEET_COLUMNS.map((c) => c.width),
      rows: plots.map((p, i) => {
        const v = { no: i + 1, title: p.title, summary: p.summary, status: SCENE_STATUS_LABEL[p.status as SceneStatus] ?? p.status, ...parseFlowNotes(p.notes) };
        return FLOW_SHEET_COLUMNS.map((c) => v[c.key] || null);
      }),
    },
    { name: PLOT_SHEET_NAME, headers: PLOT_SHEET_COLUMNS.map((c) => c.header), rows, widths: PLOT_SHEET_COLUMNS.map((c) => c.width) },
    {
      name: "書き方",
      headers: ["列", "書き方"],
      widths: [12, 70],
      rows: [
        ["（全体）", `取り込むのは「${PLOT_SHEET_NAME}」と「${FLOW_SHEET_NAME}」（全体の流れ）のシートだけです。シート名は変えないでください`],
        ["プロット", "1行＝1シーン。シーンが空の行は章そのもののプロット。章が空の行は上の行と同じ章"],
        ["（全体）", "空のセルは「変えない」。書いてあるセルだけ上書きします。表にないものは消えません"],
        ["（全体）", "行を途中に足すと、1つ上の行のすぐ後ろに入ります"],
        ...PLOT_SHEET_COLUMNS.filter((c) => c.help).map((c) => [c.header, c.help]),
        ["感情", "セルの中で改行（Alt＋Enter）して、1行に1人。きっかけは（ ）"],
        ["つながり", "種類：伏線・原因・対比・回想・並行・その他。先は「シーン名」か、同じ名前があるときは「章名 / シーン名」"],
        [FLOW_SHEET_NAME, "全体の流れ。1行＝1つの出来事。「イベント」の名前が同じものは更新します"],
        ...FLOW_SHEET_COLUMNS.filter((c) => c.help).map((c) => [`${FLOW_SHEET_NAME}：${c.header}`, c.help]),
      ],
    },
  ];
}

/* ---------------- 取り込む ---------------- */

/** 5W1H と感情：書いてあるセルだけを、今のプロットに重ねる */
function mergePlan(current: Plan, it: SheetItem, people: Map<string, string>, unknown: Set<string>): Plan {
  const next: Plan = structuredClone(current);
  for (const k of ["when", "where", "why", "how"] as const) if (it.fields[k] !== undefined) next[k] = it.fields[k]!;
  if (it.who) {
    const ids: string[] = [];
    const others: string[] = [];
    for (const name of it.who) {
      const id = people.get(norm(name));
      if (id) ids.push(id);
      else {
        others.push(name);
        unknown.add(name);
      }
    }
    next.who = { characterIds: [...new Set(ids)], others: others.join("、").slice(0, 300) };
  }
  if (it.emotions) {
    next.emotions = it.emotions.slice(0, 30).map((e) => {
      const id = people.get(norm(e.name));
      if (!id) unknown.add(e.name);
      return { characterId: id ?? null, name: id ? "" : e.name, beats: e.beats };
    });
  }
  return planSchema.parse(next);
}

/**
 * 並び順：今の順番を保ったまま、新しいものを表の位置に入れる
 * （表で1つ上の行のすぐ後ろ。上がなければ、表で次にある既存のものの前。どちらもなければ最後）
 */
export function placeNew(order: string[], sheet: string[], isNew: Set<string>): string[] {
  const out = order.filter((id) => !isNew.has(id));
  sheet.forEach((id, i) => {
    if (!isNew.has(id) || out.includes(id)) return;
    const prev = sheet.slice(0, i).reverse().find((x) => out.includes(x));
    if (prev) return void out.splice(out.indexOf(prev) + 1, 0, id);
    const next = sheet.slice(i + 1).find((x) => out.includes(x));
    if (next) return void out.splice(out.indexOf(next), 0, id);
    out.push(id);
  });
  return out;
}

const inTx = <T>(db: Db, fn: (tx: Prisma.TransactionClient) => Promise<T>) => db.$transaction(fn, { timeout: 120_000, maxWait: 20_000 });

/** 章・シーンの表：何が起きるかを調べ、保存する処理を返す（まだ保存しない） */
async function preparePlot(db: Db, projectId: string, parsed: ParsedPlotSheet): Promise<{ result: PlotSheetResult; save: (tx: Prisma.TransactionClient) => Promise<void> }> {
  const result: PlotSheetResult = { chapters: { created: 0, updated: 0 }, scenes: { created: 0, updated: 0 }, links: 0, errors: [...parsed.errors], warnings: [...parsed.warnings] };
  const { errors, warnings } = result;

  const [existing, characters] = await Promise.all([
    db.chapter.findMany({ where: { projectId }, orderBy: ORDER, select: { id: true, title: true, plan: true, scenes: { orderBy: ORDER, select: { id: true, title: true, plan: true } } } }),
    db.character.findMany({ where: { projectId }, select: { id: true, name: true } }),
  ]);
  const people = new Map(characters.map((c) => [norm(c.name), c.id]));
  const findChapter = (t: string) => existing.find((c) => norm(c.title) === norm(t)) ?? null;

  for (const c of parsed.chapters) {
    const hit = findChapter(c.title);
    if (hit) result.chapters.updated++;
    else result.chapters.created++;
    for (const s of c.scenes) {
      if (hit?.scenes.some((x) => norm(x.title) === norm(s.title))) result.scenes.updated++;
      else result.scenes.created++;
    }
  }

  // つながりの先（表のシーン＋今あるシーン）
  const keyOf = (c: string, s: string) => `${norm(c)}\n${norm(s)}`;
  const all = [
    ...parsed.chapters.flatMap((c) => c.scenes.map((s) => ({ key: keyOf(c.title, s.title), chapter: norm(c.title), title: norm(s.title) }))),
    ...existing.flatMap((c) => c.scenes.map((s) => ({ key: keyOf(c.title, s.title), chapter: norm(c.title), title: norm(s.title) }))),
  ].filter((x, i, a) => a.findIndex((y) => y.key === x.key) === i);
  type Link = { from: string; to: string; kind: SceneLinkKind; note: string | null };
  const pairs = new Map<string, Link>();
  const links = parsed.chapters.flatMap((c) =>
    c.scenes.flatMap((s) =>
      (s.links ?? []).flatMap((l) => {
        const from = keyOf(c.title, s.title);
        const m = l.target.match(/^(.+?)\s*[/／]\s*(.+)$/);
        const hits = m ? all.filter((x) => x.chapter === norm(m[1]) && x.title === norm(m[2])) : all.filter((x) => x.title === norm(l.target));
        if (hits.length !== 1) {
          warnings.push({
            row: l.row,
            message: hits.length ? `つながりの先「${l.target}」と同じ名前のシーンが複数あるので飛ばします。「章名 / シーン名」と書くと取り込めます` : `つながりの先のシーン「${l.target}」が見つからないので飛ばします`,
          });
          return [];
        }
        const to = hits[0].key;
        if (to === from) {
          warnings.push({ row: l.row, message: `「${s.title}」から自分自身へのつながりは飛ばします` });
          return [];
        }
        const pair = [from, to, l.kind].join("\t");
        const first = pairs.get(pair);
        if (first) {
          // 向きも種類も同じものは1本の線。2つ目からは、先に書いたつながりのメモに書き足す
          const parts = [...new Set([...(first.note?.split("／") ?? []), l.note].filter(Boolean))].join("／");
          first.note = parts.slice(0, LINK_NOTE_MAX) || null;
          warnings.push({
            row: l.row,
            message: `「${s.title}」→「${l.target}」の「${l.kind}」が2つ以上あるので、1本にまとめてメモを並べます${parts.length > LINK_NOTE_MAX ? `（メモは${LINK_NOTE_MAX}字までなので、後ろは入りません）` : ""}`,
          });
          return [];
        }
        const link: Link = { from, to, kind: l.kind, note: l.note || null };
        pairs.set(pair, link);
        return [link];
      }),
    ),
  );
  result.links = links.length;

  const unknown = new Set<string>();
  for (const c of parsed.chapters) for (const x of [c, ...c.scenes]) mergePlan(parsePlan(null), x, people, unknown);
  if (unknown.size) warnings.push({ row: 0, message: `人物に登録していない名前は、名前のまま取り込みます：${[...unknown].slice(0, 10).join("、")}${unknown.size > 10 ? " など" : ""}` });

  errors.sort((a, b) => a.row - b.row);
  warnings.sort((a, b) => a.row - b.row);

  const save = async (tx: Prisma.TransactionClient) => {
    const sceneIds = new Map<string, string>();
    for (const c of existing) for (const s of c.scenes) sceneIds.set(keyOf(c.title, s.title), s.id);
    const newChapters = new Set<string>();
    const sheetChapters: string[] = [];

    for (const c of parsed.chapters) {
      const hit = findChapter(c.title);
      const plan = mergePlan(parsePlan(hit?.plan ?? null), c, people, unknown);
      const data = { plan: isEmptyPlan(plan) ? null : JSON.stringify(plan), ...(c.fields.summary !== undefined ? { summary: c.fields.summary } : {}) };
      let chapterId: string;
      if (hit) chapterId = (await tx.chapter.update({ where: { id: hit.id }, data })).id;
      else {
        chapterId = (await tx.chapter.create({ data: { projectId, title: c.title, ...data } })).id;
        newChapters.add(chapterId);
      }
      sheetChapters.push(chapterId);

      const newScenes = new Set<string>();
      const sheetScenes: string[] = [];
      for (const s of c.scenes) {
        const sh = hit?.scenes.find((x) => norm(x.title) === norm(s.title)) ?? null;
        const splan = mergePlan(parsePlan(sh?.plan ?? null), s, people, unknown);
        const sdata = {
          plan: isEmptyPlan(splan) ? null : JSON.stringify(splan),
          ...(s.fields.summary !== undefined ? { summary: s.fields.summary } : {}),
          ...(s.status ? { status: s.status } : {}),
        };
        let id: string;
        if (sh) id = (await tx.scene.update({ where: { id: sh.id }, data: sdata })).id;
        else {
          id = (await tx.scene.create({ data: { chapterId, title: s.title, ...sdata } })).id;
          newScenes.add(id);
        }
        sceneIds.set(keyOf(c.title, s.title), id);
        sheetScenes.push(id);
      }
      // 新しいシーンを、表の位置に入れて並べ直す
      if (newScenes.size) {
        const order = placeNew(hit?.scenes.map((x) => x.id) ?? [], sheetScenes, newScenes);
        for (const [i, id] of order.entries()) await tx.scene.update({ where: { id }, data: { position: i } });
      }
    }
    if (newChapters.size) {
      const order = placeNew(
        existing.map((c) => c.id),
        sheetChapters,
        newChapters,
      );
      for (const [i, id] of order.entries()) await tx.chapter.update({ where: { id }, data: { position: i } });
    }

    // つながり（向きか種類が違えば別の線。同じならメモを書き換える）
    for (const l of links) {
      const fromId = sceneIds.get(l.from)!;
      const toId = sceneIds.get(l.to)!;
      await saveSceneLink(tx, { projectId, fromId, toId, kind: l.kind, note: l.note });
    }
  };
  return { result, save };
}

/** 全体の流れの表：同じ名前の出来事は書いてあるセルだけ上書きし、新しいものは表の位置に入れる */
async function prepareFlow(db: Db, projectId: string, parsed: ParsedFlowSheet) {
  const existing = await db.plot.findMany({ where: { projectId }, orderBy: ORDER, select: { id: true, title: true, notes: true } });
  const events: Count = { created: 0, updated: 0 };
  const errors = [...parsed.errors];
  const warnings = [...parsed.warnings];
  const items = parsed.events.map((e) => {
    const hit = existing.find((p) => norm(p.title) === norm(e.title)) ?? null;
    if (hit) events.updated++;
    else events.created++;
    const notes = composeFlowNotes({ ...parseFlowNotes(hit?.notes), ...e.notes });
    if (notes.length > FLOW_NOTES_MAX) errors.push({ row: e.row, message: `章・開示・狙い・メモを合わせて${FLOW_NOTES_MAX.toLocaleString()}字までにしてください` });
    return { e, hit, notes };
  });
  const save = async (tx: Prisma.TransactionClient) => {
    const created = new Set<string>();
    const ids: string[] = [];
    for (const { e, hit, notes } of items) {
      const data = { ...(e.summary !== undefined ? { summary: e.summary } : {}), ...(e.status ? { status: e.status } : {}), notes: notes || null };
      if (hit) await tx.plot.update({ where: { id: hit.id }, data });
      const id = hit?.id ?? (await tx.plot.create({ data: { projectId, title: e.title, ...data } })).id;
      if (!hit) created.add(id);
      ids.push(id);
    }
    if (!created.size) return;
    const order = placeNew(existing.map((p) => p.id), ids, created);
    for (const [i, id] of order.entries()) await tx.plot.update({ where: { id }, data: { position: i } });
  };
  return { events, errors, warnings, save };
}

async function mustProject(db: Db, projectId: string) {
  if (!(await db.novelProject.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new NotFoundError("作品");
}

/** 章・シーンの表だけを取り込む */
export async function importPlotSheet(db: Db, projectId: string, parsed: ParsedPlotSheet, opts: { dryRun?: boolean } = {}): Promise<PlotSheetResult> {
  await mustProject(db, projectId);
  const { result, save } = await preparePlot(db, projectId, parsed);
  if (!opts.dryRun && !result.errors.length) await inTx(db, save);
  return result;
}

/** ファイルを読んで取り込む（dryRun なら確認だけ）。2つのシートは一緒に保存し、どちらかに誤りがあれば両方とも保存しない */
export async function importPlotFile(db: Db, projectId: string, file: { buf: Buffer; name: string }, opts: { dryRun?: boolean } = {}): Promise<PlotFileResult> {
  await mustProject(db, projectId);
  const rows = await readPlotFile(file.buf, file.name);
  const plot = await preparePlot(db, projectId, rows.plot ? parsePlotRows(rows.plot) : { chapters: [], errors: [], warnings: [] });
  const flow = await prepareFlow(db, projectId, rows.flow ? parseFlowRows(rows.flow) : { events: [], errors: [], warnings: [] });
  const label = (list: SheetIssue[], sheet: string): Issue[] => list.map((x) => (rows.sheets.length ? { ...x, sheet } : x));
  const result: PlotFileResult = {
    ...plot.result,
    events: flow.events,
    sheets: rows.sheets,
    ignored: rows.ignored,
    errors: [...label(plot.result.errors, PLOT_SHEET_NAME), ...label(flow.errors, FLOW_SHEET_NAME)],
    warnings: [...label(plot.result.warnings, PLOT_SHEET_NAME), ...label(flow.warnings, FLOW_SHEET_NAME)],
  };
  const total = [result.chapters, result.scenes, result.events].reduce((n, c) => n + c.created + c.updated, 0);
  if (!total && !result.errors.length) result.errors.push({ row: 0, message: "取り込む行がありません" });
  if (opts.dryRun) return result;
  if (result.errors.length) throw new AppError(`取り込めない行があります（${result.errors.length}件）`, "VALIDATION");
  await inTx(db, async (tx) => {
    await plot.save(tx);
    await flow.save(tx);
  });
  return result;
}

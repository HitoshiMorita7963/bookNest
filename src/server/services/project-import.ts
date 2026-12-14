/**
 * ProjectImportService：テキスト（lib/project-import.ts の形式）から、作品のデータをまとめて取り込む
 * - 取り込み先は「今の作品」か「新しい作品」
 * - 同じ名前のもの（人物・世界観・全体の流れ・章・章の中のシーン・この作品のメモ）は、書いてある項目だけ上書きする
 * - 書いていない項目・書いていないものは今のまま（消さない）
 * - 「誰が」「感情」の人物は、作品の人物と名前で照らし合わせる。いない人物は名前のまま残す
 * - 誤り（読めない行・見つからないつながりの先 など）が1つでもあれば、何も保存しない
 */
import type { Prisma } from "@prisma/client";
import type { Db } from "@/lib/db";
import { AppError, NotFoundError } from "@/lib/errors";
import { isEmptyPlan, parsePlan, planSchema, type Plan } from "@/lib/plan";
import { parseProjectImport, type ImportItem, type ParsedImport } from "@/lib/project-import";
import { upsertTags } from "./books";

type Tx = Prisma.TransactionClient;
type Count = { created: number; updated: number };

export interface ProjectImportResult {
  projectId: string | null;
  project: "created" | "updated" | null;
  characters: Count;
  relationships: number;
  world: Count;
  plots: Count;
  chapters: Count;
  scenes: Count;
  sceneLinks: number;
  notes: Count;
  /** 取り込めない行。1つでもあれば保存しない */
  errors: { line: number; message: string }[];
  /** 保存はするが、知らせておくこと（登録していない人物 など） */
  warnings: string[];
}

const norm = (s: string) => s.replace(/[\s　]+/g, " ").trim();
const ORDER = [{ position: "asc" as const }, { createdAt: "asc" as const }];
const nullable = (v: string) => (v.trim() ? v : null);

/** 書いてある項目だけを、Prisma に渡す形にする（空は null） */
function pick(fields: Record<string, string>, keys: readonly string[], keepEmpty: readonly string[] = []) {
  const out: Record<string, string | null> = {};
  for (const k of keys) if (fields[k] !== undefined) out[k] = keepEmpty.includes(k) ? fields[k] : nullable(fields[k]);
  return out;
}

const PROJECT_KEYS = ["logline", "synopsis", "theme", "genre", "status"] as const;
const CHARACTER_KEYS = ["role", "age", "appearance", "personality", "background", "goal", "conflict", "speechStyle", "notes"] as const;

/** 5W1H と感情：書いてある項目だけを、今のプロットに重ねる */
function mergePlan(current: Plan, it: ImportItem, people: Map<string, string>, unknown: Set<string>): Plan {
  const next: Plan = structuredClone(current);
  for (const k of ["when", "where", "why", "how"] as const) if (it.fields[k] !== undefined) next[k] = it.fields[k];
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

function emptyResult(): ProjectImportResult {
  const c = () => ({ created: 0, updated: 0 });
  return { projectId: null, project: null, characters: c(), relationships: 0, world: c(), plots: c(), chapters: c(), scenes: c(), sceneLinks: 0, notes: c(), errors: [], warnings: [] };
}

/** 同じ名前が2回書かれていたら、あとのほうを誤りにする */
function dedupe<T extends ImportItem>(items: T[], what: string, errors: ProjectImportResult["errors"]): T[] {
  const seen = new Set<string>();
  return items.filter((x) => {
    const k = norm(x.title);
    if (seen.has(k)) {
      errors.push({ line: x.line, message: `${what}「${x.title}」が2回書かれています（1つにまとめてください）` });
      return false;
    }
    seen.add(k);
    return true;
  });
}

async function loadExisting(db: Db | Tx, projectId: string | null) {
  if (!projectId) return { characters: [], relationships: [], world: [], plots: [], chapters: [], notes: [] };
  const [characters, relationships, world, plots, chapters, notes] = await Promise.all([
    db.character.findMany({ where: { projectId }, orderBy: ORDER, select: { id: true, name: true, position: true } }),
    db.characterRelationship.findMany({ where: { projectId }, select: { id: true, fromId: true, toId: true } }),
    db.worldSetting.findMany({ where: { projectId }, select: { id: true, title: true } }),
    db.plot.findMany({ where: { projectId }, orderBy: ORDER, select: { id: true, title: true, position: true } }),
    db.chapter.findMany({
      where: { projectId },
      orderBy: ORDER,
      select: { id: true, title: true, plan: true, position: true, scenes: { orderBy: ORDER, select: { id: true, title: true, plan: true, position: true } } },
    }),
    db.creativeNote.findMany({ where: { usedIn: { some: { projectId } } }, select: { id: true, title: true } }),
  ]);
  return { characters, relationships, world, plots, chapters, notes };
}

/**
 * 取り込む。dryRun のときは保存せず、何件作る・更新するか と 誤り だけを返す
 */
export async function importProject(db: Db, opts: { projectId?: string | null; text: string; dryRun?: boolean }): Promise<ProjectImportResult> {
  const result = emptyResult();
  const projectId = opts.projectId ?? null;
  if (projectId) {
    const p = await db.novelProject.findUnique({ where: { id: projectId }, select: { id: true } });
    if (!p) throw new NotFoundError("作品");
  }
  const parsed: ParsedImport = parseProjectImport(opts.text);
  const errors = result.errors;
  errors.push(...parsed.errors);
  if (!projectId && !parsed.project?.fields.title) errors.push({ line: 0, message: "新しい作品として取り込むには、「# 作品」の「タイトル：」を書いてください" });

  const ex = await loadExisting(db, projectId);
  const characters = dedupe(parsed.characters, "人物", errors);
  const world = dedupe(parsed.world, "世界観", errors);
  const plots = dedupe(parsed.plots, "全体の流れ", errors);
  const chapters = dedupe(parsed.chapters, "章", errors).map((c) => ({ ...c, scenes: dedupe(c.scenes, `章「${c.title}」のシーン`, errors) }));
  const notes = dedupe(parsed.notes, "メモ", errors);

  // 作る・更新する を決める
  const find = <T extends { title?: string; name?: string }>(rows: T[], title: string) => rows.find((r) => norm(r.title ?? r.name ?? "") === norm(title)) ?? null;
  const tally = (c: Count, hit: unknown) => void (hit ? c.updated++ : c.created++);
  if (parsed.project) result.project = projectId ? "updated" : "created";
  for (const x of characters) tally(result.characters, find(ex.characters, x.title));
  for (const x of world) tally(result.world, find(ex.world, x.title));
  for (const x of plots) tally(result.plots, find(ex.plots, x.title));
  for (const x of notes) tally(result.notes, find(ex.notes, x.title));
  for (const c of chapters) {
    const hit = find(ex.chapters, c.title);
    tally(result.chapters, hit);
    for (const s of c.scenes) tally(result.scenes, hit ? find(hit.scenes, s.title) : null);
  }

  // 人物の名前（取り込む人物＋今いる人物）
  const peopleNames = new Set([...ex.characters.map((c) => norm(c.name)), ...characters.map((c) => norm(c.title))]);
  const unknown = new Set<string>();
  const relations = characters.flatMap((c) =>
    (c.relations ?? []).filter((r) => {
      if (norm(r.target) === norm(c.title)) {
        errors.push({ line: r.line, message: "同じ人物同士の関係は登録できません" });
        return false;
      }
      if (!peopleNames.has(norm(r.target))) {
        result.warnings.push(`「${c.title}」と「${r.target}」の関係は、人物「${r.target}」がいないため取り込みません`);
        return false;
      }
      if (!r.label) {
        errors.push({ line: r.line, message: "関係（幼馴染・ライバル など）を書いてください" });
        return false;
      }
      return true;
    }).map((r) => ({ from: norm(c.title), to: norm(r.target), label: r.label, notes: r.notes })),
  );
  result.relationships = relations.length;

  // シーンのつながりの先（取り込むシーン＋今あるシーン）
  const sceneKeys = [
    ...chapters.flatMap((c) => c.scenes.map((s) => ({ key: `${norm(c.title)}/${norm(s.title)}`, chapter: norm(c.title), title: norm(s.title) }))),
    ...ex.chapters.flatMap((c) => c.scenes.map((s) => ({ key: `${norm(c.title)}/${norm(s.title)}`, chapter: norm(c.title), title: norm(s.title) }))),
  ].filter((x, i, a) => a.findIndex((y) => y.key === x.key) === i);
  const pairs = new Set<string>();
  const sceneLinks = chapters.flatMap((c) =>
    c.scenes.flatMap((s) =>
      (s.links ?? []).flatMap((l) => {
        const from = `${norm(c.title)}/${norm(s.title)}`;
        const m = l.target.match(/^(.+?)\s*[/／]\s*(.+)$/);
        const hits = m ? sceneKeys.filter((x) => x.chapter === norm(m[1]) && x.title === norm(m[2])) : sceneKeys.filter((x) => x.title === norm(l.target));
        if (hits.length !== 1) {
          errors.push({
            line: l.line,
            message: hits.length ? `つながりの先「${l.target}」と同じ名前のシーンが複数あります。「章名 / シーン名」で書いてください` : `つながりの先のシーン「${l.target}」が見つかりません`,
          });
          return [];
        }
        if (hits[0].key === from) {
          errors.push({ line: l.line, message: "同じシーンどうしはつなげられません" });
          return [];
        }
        // 2つのシーンの間のつながりは1本だけ（向きが逆でも同じ組み合わせ）
        const pair = [from, hits[0].key].sort().join("\n");
        if (pairs.has(pair)) {
          errors.push({ line: l.line, message: `「${s.title}」と「${l.target}」のつながりが2回書かれています（2つのシーンの間は1本です）` });
          return [];
        }
        pairs.add(pair);
        return [{ from, to: hits[0].key, kind: l.kind, note: l.note || null }];
      }),
    ),
  );
  result.sceneLinks = sceneLinks.length;

  // 登録していない人物（誰が・感情）を知らせる
  const peopleForCheck = new Map([...peopleNames].map((n) => [n, n]));
  for (const c of chapters) for (const x of [c, ...c.scenes]) mergePlan(parsePlan(null), x, peopleForCheck, unknown);
  if (unknown.size) result.warnings.push(`人物として登録していない名前は、名前のまま取り込みます：${[...unknown].slice(0, 10).join("、")}${unknown.size > 10 ? " など" : ""}`);

  errors.sort((a, b) => a.line - b.line);
  if (opts.dryRun || errors.length) return result;

  // ---------------- 保存 ----------------
  result.projectId = await db.$transaction(
    async (tx) => {
      // 作品
      let pid = projectId;
      const pf = parsed.project?.fields ?? {};
      const projectData = { ...pick(pf, PROJECT_KEYS), ...(pf.title ? { title: pf.title } : {}) };
      if (!pid) pid = (await tx.novelProject.create({ data: { title: pf.title, ...projectData, status: pf.status ?? "IDEA" } })).id;
      else if (Object.keys(projectData).length) await tx.novelProject.update({ where: { id: pid }, data: projectData });

      // 人物
      const people = new Map(ex.characters.map((c) => [norm(c.name), c.id]));
      let pos = Math.max(-1, ...ex.characters.map((c) => c.position)) + 1;
      for (const c of characters) {
        const data = pick(c.fields, CHARACTER_KEYS);
        const id = people.get(norm(c.title));
        if (id) await tx.character.update({ where: { id }, data });
        else people.set(norm(c.title), (await tx.character.create({ data: { projectId: pid, name: c.title, position: pos++, ...data } })).id);
      }
      // 関係：同じ2人の関係があれば書き換える（向きはどちらでも）
      for (const r of relations) {
        const fromId = people.get(r.from)!;
        const toId = people.get(r.to)!;
        const same = await tx.characterRelationship.findFirst({ where: { projectId: pid, fromId, toId } });
        if (same) await tx.characterRelationship.update({ where: { id: same.id }, data: { label: r.label, notes: nullable(r.notes) } });
        else await tx.characterRelationship.create({ data: { projectId: pid, fromId, toId, label: r.label, notes: nullable(r.notes) } });
      }

      // 世界観
      for (const w of world) {
        const hit = find(ex.world, w.title);
        const data = { ...(w.fields.category !== undefined ? { category: w.fields.category || "その他" } : {}), ...(w.fields.content !== undefined ? { content: w.fields.content } : {}) };
        if (hit) await tx.worldSetting.update({ where: { id: hit.id }, data });
        else await tx.worldSetting.create({ data: { projectId: pid, title: w.title, ...data } });
      }

      // 全体の流れ
      pos = Math.max(-1, ...ex.plots.map((p) => p.position)) + 1;
      for (const p of plots) {
        const hit = find(ex.plots, p.title);
        const data = pick(p.fields, ["summary", "notes", "status"]);
        if (hit) await tx.plot.update({ where: { id: hit.id }, data });
        else await tx.plot.create({ data: { projectId: pid, title: p.title, position: pos++, ...data, status: p.fields.status ?? "IDEA" } });
      }

      // 本文（章・シーン）
      const sceneIds = new Map<string, string>();
      for (const c of ex.chapters) for (const s of c.scenes) sceneIds.set(`${norm(c.title)}/${norm(s.title)}`, s.id);
      pos = Math.max(-1, ...ex.chapters.map((c) => c.position)) + 1;
      for (const c of chapters) {
        const hit = find(ex.chapters, c.title);
        const plan = mergePlan(parsePlan(hit?.plan ?? null), c, people, unknown);
        const data = { plan: isEmptyPlan(plan) ? null : JSON.stringify(plan), ...pick(c.fields, ["summary"]) };
        const chapterId = hit ? (await tx.chapter.update({ where: { id: hit.id }, data })).id : (await tx.chapter.create({ data: { projectId: pid, title: c.title, position: pos++, ...data } })).id;
        let spos = Math.max(-1, ...(hit?.scenes.map((s) => s.position) ?? [])) + 1;
        for (const s of c.scenes) {
          const sh = hit ? find(hit.scenes, s.title) : null;
          const splan = mergePlan(parsePlan(sh?.plan ?? null), s, people, unknown);
          const sdata = { plan: isEmptyPlan(splan) ? null : JSON.stringify(splan), ...pick(s.fields, ["summary", "content", "status"]) };
          const id = sh ? (await tx.scene.update({ where: { id: sh.id }, data: sdata })).id : (await tx.scene.create({ data: { chapterId, title: s.title, position: spos++, ...sdata, status: s.fields.status ?? "IDEA" } })).id;
          sceneIds.set(`${norm(c.title)}/${norm(s.title)}`, id);
        }
      }
      // シーンのつながり（2つのシーンの間は1本。逆向きがあれば置き換える）
      for (const l of sceneLinks) {
        const fromId = sceneIds.get(l.from)!;
        const toId = sceneIds.get(l.to)!;
        await tx.sceneLink.deleteMany({ where: { fromId: toId, toId: fromId } });
        await tx.sceneLink.upsert({ where: { fromId_toId: { fromId, toId } }, create: { projectId: pid, fromId, toId, kind: l.kind, note: l.note }, update: { kind: l.kind, note: l.note } });
      }

      // メモ（この作品に紐づける）
      for (const n of notes) {
        const hit = find(ex.notes, n.title);
        const data = { ...(n.fields.content !== undefined ? { content: n.fields.content } : {}), ...(n.fields.category ? { category: n.fields.category } : {}), ...(n.fields.status ? { status: n.fields.status } : {}) };
        const tagIds = n.tags ? await upsertTags(tx, n.tags) : null;
        if (hit) {
          await tx.creativeNote.update({ where: { id: hit.id }, data: { ...data, ...(tagIds ? { tags: { deleteMany: {}, create: tagIds.map((tagId) => ({ tagId })) } } : {}) } });
        } else {
          await tx.creativeNote.create({
            data: { title: n.title, status: "IN_USE", ...data, tags: { create: (tagIds ?? []).map((tagId) => ({ tagId })) }, usedIn: { create: { projectId: pid } } },
          });
        }
      }
      return pid;
    },
    { timeout: 120_000, maxWait: 20_000 },
  );
  return result;
}

/** 取り込む（誤りがあれば保存せずに知らせる） */
export async function importProjectStrict(db: Db, opts: { projectId?: string | null; text: string }) {
  const r = await importProject(db, opts);
  if (r.errors.length) throw new AppError(`取り込めない行があります（${r.errors.length}件）`, "VALIDATION");
  return r;
}

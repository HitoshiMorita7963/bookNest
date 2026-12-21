/**
 * 本文に出てくる人物・世界観を見つける（執筆画面の「設定」パネル用）。
 * 名前・タイトルが本文にそのまま書かれているものを、最初に出てくる順に並べる。
 */
export interface CodexCharacter {
  id: string;
  name: string;
  role: string | null;
  age: string | null;
  appearance: string | null;
  personality: string | null;
  speechStyle: string | null;
  goal: string | null;
}
export interface CodexWorld {
  id: string;
  title: string;
  category: string;
  content: string;
}
export interface Codex {
  characters: CodexCharacter[];
  world: CodexWorld[];
}
export type CodexEntry = ({ kind: "character" } & CodexCharacter) | ({ kind: "world" } & CodexWorld);

/** 本文に出てくるもの（first：最初に出てくる位置、count：出てくる回数） */
export function codexInText(text: string, codex: Codex): (CodexEntry & { first: number; count: number })[] {
  const hits = (word: string) => {
    const w = word.trim();
    // 1字の名前・タイトルは、ほかの語の一部と区別できないので数えない
    if ([...w].length < 2) return { first: -1, count: 0 };
    let count = 0;
    let i = text.indexOf(w);
    const first = i;
    while (i >= 0) {
      count++;
      i = text.indexOf(w, i + w.length);
    }
    return { first, count };
  };
  const all: (CodexEntry & { first: number; count: number })[] = [
    ...codex.characters.map((c) => ({ kind: "character" as const, ...c, ...hits(c.name) })),
    ...codex.world.map((w) => ({ kind: "world" as const, ...w, ...hits(w.title) })),
  ];
  return all.filter((x) => x.count > 0).sort((a, b) => a.first - b.first);
}

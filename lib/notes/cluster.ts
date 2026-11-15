// 유목화 6단계 — 모두 순수 함수(같은 입력이면 항상 같은 출력). PROMPT 8-A
// 1 개념 뽑기 → 2 글 비교 → 3 연결 무게 → 4 묶기 → 5 이름 붙이기 → 6 안정화
import type { NoteCluster } from "@/lib/types";

// 한국어 조사·어미. 여러 글자 조사는 언제나 떼고,
// 한 글자 조사(가·이·의·도…)는 명사 끝 글자와 헷갈리므로(평가·회의·국가) 같은 글에 조사 없는 형태가 있을 때만 뗍니다.
const JOSA_LONG = [
  "에서부터", "으로부터", "이었습니다", "였습니다", "입니다", "합니다", "했습니다", "에게서", "한테서", "께서는",
  "에서는", "으로는", "이라는", "라는", "에서", "으로", "에게", "한테", "께서", "부터", "까지", "처럼", "보다",
  "이랑", "하고", "이나", "이다", "에는", "와는", "과는", "들은", "들이", "들을", "들의",
];
const JOSA_SAFE = ["을", "를", "은", "는", "에"]; // 명사 끝에 거의 오지 않음 → 언제나 뗌
const JOSA_AMBIGUOUS = ["이", "가", "의", "로", "와", "과", "도", "만", "나", "랑", "들"];

export function stripJosa(word: string, known: Set<string> = new Set()): string {
  for (const j of JOSA_LONG) {
    if (word.length > j.length + 1 && word.endsWith(j)) return word.slice(0, -j.length);
  }
  for (const j of JOSA_SAFE) {
    if (word.length > 2 && word.endsWith(j)) return word.slice(0, -1);
  }
  for (const j of JOSA_AMBIGUOUS) {
    if (word.length > 2 && word.endsWith(j) && known.has(word.slice(0, -1))) return word.slice(0, -1);
  }
  return word;
}
const STOP = new Set([
  "그리고", "하지만", "그래서", "그러나", "또는", "및", "등", "것", "수", "때", "더", "잘", "좀", "또", "이번", "오늘", "내일",
  "우리", "저는", "제가", "나는", "있다", "없다", "있는", "없는", "하는", "한다", "했다", "하기", "위한", "대한", "통해",
  "때문", "정도", "경우", "관련", "내용", "부분", "생각", "같은", "이런", "그런", "어떤", "모든", "각각", "the", "and", "for",
]);


/** 1. 개념 뽑기: 조사를 떼고 빈도로 상위 N개(제목은 가중치 2) */
export function extractConcepts(title: string, body: string, max = 8): string[] {
  const freq = new Map<string, number>();
  const all = `${title} ${body}`.toLowerCase().match(/[가-힣A-Za-z0-9]{2,}/g) ?? [];
  // 같은 글에 나온 형태들(조사를 확실히 뗀 것 포함) — 한 글자 조사를 뗄지 판단하는 근거
  const known = new Set(all.flatMap((w) => [w, stripJosa(w)]));
  const add = (text: string, w: number) => {
    for (const raw of text.match(/[가-힣A-Za-z0-9]{2,}/g) ?? []) {
      const word = stripJosa(raw.toLowerCase(), known);
      if (word.length < 2 || STOP.has(word) || /^\d+$/.test(word)) continue;
      freq.set(word, (freq.get(word) ?? 0) + w);
    }
  };
  add(title, 2);
  add(body, 1);
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([w]) => w);
}

/** 2. 글 비교: 개념 집합의 겹침(자카드) 0~1 */
export function similarity(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const A = new Set(a);
  const inter = b.filter((x) => A.has(x)).length;
  return inter / (A.size + new Set(b).size - inter);
}

/** [[제목]] 링크 */
export function links(body: string): string[] {
  return [...body.matchAll(/\[\[([^\]]+)\]\]/g)].map((m) => m[1].trim());
}

export interface NoteInput {
  id: string;
  title: string;
  concepts: string[];
  body: string;
}
export interface Edge {
  a: string;
  b: string;
  w: number;
}

/** 3. 연결 무게: 개념 겹침 + 링크 보너스(0.5) */
export function weights(notes: NoteInput[]): Edge[] {
  const sorted = [...notes].sort((x, y) => x.id.localeCompare(y.id));
  const byTitle = new Map(sorted.map((n) => [n.title.trim(), n.id]));
  const linked = new Set<string>();
  for (const n of sorted) {
    for (const t of links(n.body)) {
      const target = byTitle.get(t);
      if (target && target !== n.id) linked.add([n.id, target].sort().join("|"));
    }
  }
  const edges: Edge[] = [];
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i];
      const b = sorted[j];
      const w = similarity(a.concepts, b.concepts) + (linked.has([a.id, b.id].sort().join("|")) ? 0.5 : 0);
      if (w > 0) edges.push({ a: a.id, b: b.id, w: Math.round(w * 1000) / 1000 });
    }
  }
  return edges;
}

/** 4. 묶기: 무게가 기준 이상인 것끼리 연결된 덩어리(2개 이상만 묶음) */
export function group(noteIds: string[], edges: Edge[], threshold = 0.2): string[][] {
  const parent = new Map(noteIds.map((id) => [id, id]));
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r) as string;
    return r;
  };
  for (const e of edges) {
    if (e.w < threshold || !parent.has(e.a) || !parent.has(e.b)) continue;
    const [ra, rb] = [find(e.a), find(e.b)].sort();
    if (ra !== rb) parent.set(rb, ra);
  }
  const groups = new Map<string, string[]>();
  for (const id of [...noteIds].sort()) {
    const r = find(id);
    groups.set(r, [...(groups.get(r) ?? []), id]);
  }
  return [...groups.values()].filter((g) => g.length >= 2).sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]));
}

/** 5. 이름 붙이기: 묶음 안에서 가장 많이 나온 개념(겹치면 두 번째 개념을 덧붙임) */
export function nameGroups(groups: string[][], conceptsOf: Map<string, string[]>): { ids: string[]; name: string; concepts: string[] }[] {
  const used = new Set<string>();
  return groups.map((ids) => {
    const freq = new Map<string, number>();
    for (const id of ids) for (const c of conceptsOf.get(id) ?? []) freq.set(c, (freq.get(c) ?? 0) + 1);
    const top = [...freq.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([c]) => c);
    let name = top[0] ?? "묶음";
    if (used.has(name)) name = `${name}·${top.find((c) => !used.has(c) && c !== top[0]) ?? ids.length}`;
    used.add(name);
    return { ids, name, concepts: top.slice(0, 5) };
  });
}

export const PALETTE = ["#2f6fdb", "#e0792b", "#7a52c7", "#1f9d74", "#c9407a", "#b07a12", "#3c8fa5", "#8a6d3b", "#5b6b2f", "#a23b3b"];

function hashId(ids: string[]): string {
  let h = 2166136261;
  for (const ch of ids.join(",")) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return `c_${(h >>> 0).toString(36)}`;
}

/** 6. 안정화: 지난번 묶음과 많이 겹치면 이름·색·id를 그대로 물려받습니다. */
export function stabilize(prev: NoteCluster[], named: { ids: string[]; name: string; concepts: string[] }[]): NoteCluster[] {
  const taken = new Set<string>();
  const usedColors = new Set<string>();
  const result: NoteCluster[] = [];
  const pending: typeof named = [];
  for (const g of named) {
    let best: NoteCluster | null = null;
    let bestScore = 0;
    for (const p of prev) {
      if (taken.has(p.id)) continue;
      const score = similarity(p.noteIds, g.ids);
      if (score > bestScore) {
        best = p;
        bestScore = score;
      }
    }
    if (best && bestScore >= 0.34) {
      taken.add(best.id);
      usedColors.add(best.color);
      result.push({ id: best.id, name: best.name, color: best.color, concepts: g.concepts, noteIds: g.ids });
    } else pending.push(g);
  }
  for (const g of pending) {
    const color = PALETTE.find((c) => !usedColors.has(c)) ?? PALETTE[result.length % PALETTE.length];
    usedColors.add(color);
    result.push({ id: hashId(g.ids), name: g.name, color, concepts: g.concepts, noteIds: g.ids });
  }
  return result.sort((a, b) => b.noteIds.length - a.noteIds.length || a.id.localeCompare(b.id));
}

/** 6단계를 한 번에 */
export function runClustering(notes: NoteInput[], prev: NoteCluster[] = [], threshold = 0.2): { clusters: NoteCluster[]; edges: Edge[] } {
  const edges = weights(notes);
  const groups = group(notes.map((n) => n.id), edges, threshold);
  const named = nameGroups(groups, new Map(notes.map((n) => [n.id, n.concepts])));
  return { clusters: stabilize(prev, named), edges };
}

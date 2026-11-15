// 지식 노트 저장·유목화. 저장은 저장 창구, 계산은 cluster.ts 순수 함수.
import { audit, getStore, newId } from "@/lib/data";
import type { Note, NoteCluster } from "@/lib/types";
import { getAreas } from "@/lib/settings";
import { extractConcepts, runClustering, type Edge } from "./cluster";

const KINDS: Note["kind"][] = ["자료", "노트", "결과물"];

export function cleanNoteInput(b: Partial<Note>, areaCodes: string[], prev?: Note): Omit<Note, "id" | "createdAt"> {
  const title = String(b.title ?? prev?.title ?? "").trim().slice(0, 120) || "제목 없음";
  const body = String(b.body ?? prev?.body ?? "").slice(0, 20000);
  const aiLocked = b.aiLocked ?? prev?.aiLocked ?? false;
  const manual = Array.isArray(b.concepts) ? b.concepts.map((c) => String(c).trim()).filter(Boolean).slice(0, 12) : null;
  return {
    title,
    kind: KINDS.includes(b.kind as Note["kind"]) ? (b.kind as Note["kind"]) : prev?.kind ?? "노트",
    area: areaCodes.includes(String(b.area)) ? String(b.area) : prev?.area ?? areaCodes[0],
    // 잠긴 노트는 사람이 정한 개념을 그대로, 아니면 코드가 뽑음
    concepts: manual ?? (aiLocked && prev ? prev.concepts : extractConcepts(title, body)),
    cluster: prev?.cluster ?? null,
    aiLocked,
    body,
    status: prev?.status ?? "active",
    updatedAt: new Date().toISOString(),
  };
}

export async function createNote(b: Partial<Note>): Promise<Note> {
  const codes = (await getAreas()).map((a) => a.code);
  const n: Note = { id: newId("n_"), createdAt: new Date().toISOString(), ...cleanNoteInput(b, codes) };
  await getStore().insert("notes", n);
  return n;
}

export async function updateNote(id: string, b: Partial<Note>): Promise<Note | null> {
  const store = getStore();
  const prev = await store.get("notes", id);
  if (!prev || prev.status !== "active") return null;
  const codes = (await getAreas()).map((a) => a.code);
  return store.update("notes", id, cleanNoteInput(b, codes, prev));
}

/** 미리 보기(apply=false) 또는 적용(apply=true). 적용해도 노트 내용은 바꾸지 않고 묶음 표시만. */
export async function clusterNotes(apply: boolean): Promise<{ clusters: NoteCluster[]; edges: Edge[] }> {
  const store = getStore();
  const notes = (await store.list("notes")).filter((n) => n.status === "active");
  const prev = await store.list("clusters");
  const r = runClustering(notes.map((n) => ({ id: n.id, title: n.title, concepts: n.concepts, body: n.body })), prev);
  if (apply) {
    const of = new Map<string, string>();
    for (const c of r.clusters) for (const id of c.noteIds) of.set(id, c.id);
    for (const n of notes) {
      const cid = of.get(n.id) ?? null;
      if (n.cluster !== cid) await store.update("notes", n.id, { cluster: cid });
    }
    for (const c of r.clusters) {
      if (await store.get("clusters", c.id)) await store.update("clusters", c.id, c);
      else await store.insert("clusters", c);
    }
    // 이번에 사라진 묶음은 비워 둠(행은 남겨 다음 안정화에 쓰임)
    for (const p of prev) if (!r.clusters.some((c) => c.id === p.id)) await store.update("clusters", p.id, { noteIds: [] });
    await audit("사람", "지식 유목화 적용", "지식 노트", `묶음 ${r.clusters.length}개`);
  }
  return r;
}

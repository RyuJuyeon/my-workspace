"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Note, NoteCluster } from "@/lib/types";
import styles from "./notes.module.css";

interface Area {
  code: string;
  name: string;
  color: string;
}
interface Edge {
  a: string;
  b: string;
  w: number;
}
const EMPTY = { title: "", body: "", kind: "노트" as Note["kind"], area: "", aiLocked: false };

async function json(url: string, method: string, data?: unknown) {
  const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data) });
  return { ok: r.ok, json: (await r.json().catch(() => ({}))) as Record<string, unknown> };
}

export default function NotesClient({ areas }: { areas: Area[] }) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [trash, setTrash] = useState<{ id: string; title: string }[]>([]);
  const [clusters, setClusters] = useState<NoteCluster[]>([]);
  const [preview, setPreview] = useState<{ clusters: NoteCluster[]; edges: Edge[] } | null>(null);
  const [edit, setEdit] = useState<(typeof EMPTY & { id?: string })>({ ...EMPTY, area: areas[0]?.code ?? "" });
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/notes", { cache: "no-store" });
    if (!r.ok) return;
    const d = (await r.json()) as { notes: Note[]; trash: { id: string; title: string }[]; clusters: NoteCluster[] };
    setNotes(d.notes);
    setTrash(d.trash);
    setClusters(d.clusters);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const say = (m: string) => {
    setMsg(m);
    setTimeout(() => setMsg(null), 4000);
  };
  const areaOf = useMemo(() => new Map(areas.map((a) => [a.code, a])), [areas]);
  const shown = notes.filter((n) => !q || `${n.title} ${n.body} ${n.concepts.join(" ")}`.toLowerCase().includes(q.toLowerCase()));
  const view = preview ?? { clusters, edges: [] };

  const save = async () => {
    const r = edit.id ? await json(`/api/notes/${edit.id}`, "PATCH", edit) : await json("/api/notes", "POST", edit);
    if (r.ok) {
      say(edit.id ? "저장했습니다" : "노트를 만들었습니다");
      setEdit({ ...EMPTY, area: edit.area });
      await load();
    } else say(String(r.json.error ?? "저장 실패"));
  };

  return (
    <div className={styles.page}>
      <div className={styles.split}>
        <section className="card">
          <h2>{edit.id ? "노트 고치기" : "새 노트"} <small>개념은 코드가 뽑습니다 · AI 잠금이면 그대로</small></h2>
          <div className={styles.form}>
            <input className="input" placeholder="제목" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
            <div className={styles.row}>
              <select className="input" aria-label="종류" value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value as Note["kind"] })}>
                <option>노트</option><option>자료</option><option>결과물</option>
              </select>
              <select className="input" aria-label="영역" value={edit.area} onChange={(e) => setEdit({ ...edit, area: e.target.value })}>
                {areas.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}
              </select>
              <label className={styles.lock}>
                <input type="checkbox" checked={edit.aiLocked} onChange={(e) => setEdit({ ...edit, aiLocked: e.target.checked })} /> AI 잠금
              </label>
            </div>
            <textarea className="input" rows={8} placeholder="본문 — 다른 노트를 [[제목]] 으로 연결할 수 있습니다" value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
            <div className={styles.row}>
              <button className="btn btn-primary" disabled={!edit.title.trim()} onClick={save}>{edit.id ? "저장" : "만들기"}</button>
              {edit.id && <button className="btn" onClick={() => setEdit({ ...EMPTY, area: edit.area })}>새로 쓰기</button>}
              {edit.id && (
                <button className="btn btn-warn" onClick={async () => {
                  const r = await json(`/api/notes/${edit.id}/trash`, "POST");
                  say(r.ok ? "휴지통 이동을 승인함에 올렸습니다" : String(r.json.error ?? "실패"));
                }}>휴지통…</button>
              )}
            </div>
          </div>
        </section>

        <section className="card">
          <h2>노트 <small>{notes.length}개</small></h2>
          <input className="input" style={{ width: "100%", marginBottom: 8 }} placeholder="찾기" value={q} onChange={(e) => setQ(e.target.value)} />
          {shown.length === 0 && <div className="empty">노트가 없습니다. 왼쪽에서 만들어 보세요.</div>}
          <ul className={styles.list}>
            {shown.map((n) => {
              const c = clusters.find((x) => x.id === n.cluster);
              return (
                <li key={n.id}>
                  <button className={styles.item} onClick={() => setEdit({ id: n.id, title: n.title, body: n.body, kind: n.kind, area: n.area, aiLocked: n.aiLocked })}>
                    <strong>{n.title}</strong>
                    <span className={styles.meta}>
                      <span className="chip"><i className="dot" style={{ background: areaOf.get(n.area)?.color }} />{areaOf.get(n.area)?.name}</span>
                      <span className="chip">{n.kind}</span>
                      {c && <span className="chip" style={{ borderColor: c.color, color: c.color }}>{c.name}</span>}
                      {n.aiLocked && <span className="chip">잠금</span>}
                    </span>
                    <span className="muted">{n.concepts.slice(0, 5).join(" · ")}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {trash.length > 0 && <p className="muted">휴지통 {trash.length}개 — 승인함 화면에서 복원할 수 있습니다.</p>}
        </section>
      </div>

      <section className="card">
        <h2>유목화 <small>비슷한 노트끼리 묶기 · 같은 데이터면 이름·색이 그대로</small></h2>
        <div className={styles.row}>
          <button className="btn" disabled={notes.length < 2} onClick={async () => {
            const r = await json("/api/notes/cluster", "POST", { apply: false });
            if (r.ok) setPreview(r.json as unknown as { clusters: NoteCluster[]; edges: Edge[] });
          }}>미리 보기</button>
          <button className="btn btn-primary" disabled={!preview} onClick={async () => {
            const r = await json("/api/notes/cluster", "POST", { apply: true });
            if (r.ok) {
              setPreview(null);
              say("유목화를 적용했습니다");
              await load();
            }
          }}>적용</button>
          {preview && <span className="muted">미리 보기 중 — 적용해야 저장됩니다</span>}
        </div>
        {view.clusters.length === 0 ? (
          <div className="empty">아직 묶음이 없습니다. 노트가 쌓이면 "미리 보기"를 눌러 보세요.</div>
        ) : (
          <>
            <Graph notes={notes} clusters={view.clusters} edges={view.edges} />
            <div className={styles.clusters}>
              {view.clusters.map((c) => (
                <div key={c.id} className={styles.cluster} style={{ borderColor: c.color }}>
                  <strong style={{ color: c.color }}>{c.name}</strong> <span className="muted">{c.noteIds.length}개</span>
                  <div className="muted">{c.concepts.join(" · ")}</div>
                  <ul>
                    {c.noteIds.map((id) => <li key={id}>{notes.find((n) => n.id === id)?.title ?? id}</li>)}
                  </ul>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      <Vault say={say} />
      {msg && <div className={styles.toast} role="status">{msg}</div>}
    </div>
  );
}

/** 묶음마다 칸을 나눠 원형으로 놓는 결정적 배치(실행할 때마다 같은 모양) */
function Graph({ notes, clusters, edges }: { notes: Note[]; clusters: NoteCluster[]; edges: Edge[] }) {
  const W = 960, H = 240;
  const pos = new Map<string, { x: number; y: number; color: string }>();
  const colW = W / Math.max(1, clusters.length);
  clusters.forEach((c, ci) => {
    const cx = colW * (ci + 0.5);
    const cy = H / 2;
    const r = Math.min(colW * 0.32, 85, 28 + c.noteIds.length * 12);
    c.noteIds.forEach((id, i) => {
      const t = -Math.PI / 2 + (i / c.noteIds.length) * Math.PI * 2;
      pos.set(id, { x: cx + Math.cos(t) * r, y: cy + Math.sin(t) * r * 0.8, color: c.color });
    });
  });
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={styles.graph} role="img" aria-label="지식 노트 묶음 그래프">
      {clusters.map((c, ci) => (
        <text key={c.id} x={colW * (ci + 0.5)} y={22} textAnchor="middle" fontSize="14" fontWeight="700" fill={c.color}>{c.name}</text>
      ))}
      {edges.filter((e) => e.w >= 0.2 && pos.has(e.a) && pos.has(e.b)).map((e) => {
        const a = pos.get(e.a)!, b = pos.get(e.b)!;
        return <line key={`${e.a}-${e.b}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#c9c3b8" strokeWidth={1 + e.w * 3} />;
      })}
      {[...pos.entries()].map(([id, p]) => (
        <g key={id}>
          <circle cx={p.x} cy={p.y} r={8} fill={p.color} />
          <text x={p.x} y={p.y + 22} textAnchor="middle" fontSize="12" fill="#4a545d">{(notes.find((n) => n.id === id)?.title ?? "").slice(0, 12)}</text>
        </g>
      ))}
    </svg>
  );
}

function Vault({ say }: { say: (m: string) => void }) {
  const [dir, setDir] = useState<string>("");
  useEffect(() => {
    void fetch("/api/vault").then(async (r) => r.ok && setDir(((await r.json()) as { dir: string }).dir));
  }, []);
  const run = async (action: "init" | "export" | "daily", done: (j: Record<string, unknown>) => string) => {
    const r = await json("/api/vault", "POST", { action });
    say(r.ok ? done(r.json) : String(r.json.error ?? "실패"));
  };
  return (
    <section className="card">
      <h2>두뇌 볼트 <small>AI가 먼저 읽는 마크다운 폴더 · PC에만 저장</small></h2>
      <p className="muted" style={{ marginTop: 0 }}>위치: <code>{dir}</code></p>
      <div className={styles.row}>
        <button className="btn" onClick={() => run("init", (j) => `초기화 완료 — 새로 만든 파일 ${(j.created as string[]).length}개(있던 파일은 그대로)`)}>초기화</button>
        <button className="btn" onClick={() => run("export", (j) => `노트 ${String(j.written)}개를 지식/ 폴더로 내보냈습니다`)}>노트 내보내기</button>
        <button className="btn" onClick={() => run("daily", (j) => String(j.message))}>오늘 하루 기록 만들기</button>
      </div>
      <p className="muted">매일 21:30에 하루 기록이 자동으로 만들어집니다(볼트를 초기화한 뒤부터).</p>
    </section>
  );
}

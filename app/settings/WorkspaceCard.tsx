"use client";

import { useCallback, useEffect, useState } from "react";
import type { Area, DashboardEntry, DayBlock } from "@/lib/types";
import styles from "./settings.module.css";

interface Workspace {
  areas: Area[];
  dayBlocks: DayBlock[];
  dashboards: { types: string[]; items: DashboardEntry[] };
}
type Section = "areas" | "blocks" | "sites";

async function save(body: unknown): Promise<{ ok: boolean; error?: string }> {
  const r = await fetch("/api/settings/workspace", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as { error?: string };
  return { ok: r.ok, error: j.error };
}

/** 영역·하루 시간대·대시보드 사이트를 화면에서 고칩니다(메모장으로 파일을 열 필요 없음). */
export default function WorkspaceCard() {
  const [ws, setWs] = useState<Workspace | null>(null);
  const [section, setSection] = useState<Section>("areas");
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/settings/workspace", { cache: "no-store" });
    if (r.ok) setWs((await r.json()) as Workspace);
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (!ws) return <section className="card">설정을 불러오는 중…</section>;

  const done = async (body: unknown, ok: string) => {
    const r = await save(body);
    setMsg(r.ok ? { text: ok } : { text: r.error ?? "저장하지 못했습니다.", bad: true });
    if (r.ok) await load();
  };

  return (
    <section className="card">
      <h2>내 작업 공간 <small>여기서 고치면 바로 모든 화면에 반영됩니다</small></h2>
      <div className={styles.segment} role="tablist">
        {([["areas", "업무 영역"], ["blocks", "하루 시간대"], ["sites", "대시보드 사이트"]] as [Section, string][]).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={section === k} className={section === k ? styles.segOn : ""} onClick={() => { setSection(k); setMsg(null); }}>{l}</button>
        ))}
      </div>
      {msg && <p className={`notice ${msg.bad ? "notice-warn" : ""}`}>{msg.text}</p>}
      {section === "areas" && <AreasEditor key={JSON.stringify(ws.areas)} areas={ws.areas} onSave={(areas) => done({ areas }, "업무 영역을 저장했습니다.")} />}
      {section === "blocks" && <BlocksEditor key={JSON.stringify(ws.dayBlocks)} blocks={ws.dayBlocks} onSave={(dayBlocks) => done({ dayBlocks }, "하루 시간대를 저장했습니다.")} />}
      {section === "sites" && <SitesEditor key={JSON.stringify(ws.dashboards)} data={ws.dashboards} onSave={(dashboards) => done({ dashboards }, "대시보드 사이트를 저장했습니다.")} />}
    </section>
  );
}

function AreasEditor({ areas, onSave }: { areas: Area[]; onSave: (a: Partial<Area>[]) => void }) {
  const [rows, setRows] = useState<Partial<Area>[]>(areas);
  const set = (i: number, p: Partial<Area>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <div className={styles.editorList}>
      <p className="muted">이름·색·설명을 바꿀 수 있습니다. 이미 할 일이 연결된 영역은 빼지 못하고, 새 영역은 추가할 수 있어요.</p>
      {rows.map((r, i) => (
        <div key={r.code ?? `new${i}`} className={styles.areaRow}>
          <input type="color" className={styles.color} aria-label={`${r.name} 색`} value={r.color ?? "#6b7785"} onChange={(e) => set(i, { color: e.target.value })} />
          <input className="input" aria-label="영역 이름" value={r.name ?? ""} placeholder="영역 이름" onChange={(e) => set(i, { name: e.target.value })} />
          <input className="input" aria-label="설명" value={r.description ?? ""} placeholder="무엇을 담나요? (예: 수업 준비·평가)" onChange={(e) => set(i, { description: e.target.value })} />
          {!areas.some((a) => a.code === r.code) && (
            <button className="btn btn-sm btn-ghost" onClick={() => setRows(rows.filter((_, j) => j !== i))}>빼기</button>
          )}
        </div>
      ))}
      <div className={styles.editorFoot}>
        <button className="btn btn-sm" disabled={rows.length >= 12} onClick={() => setRows([...rows, { name: "", color: "#3c8fa5", description: "" }])}>영역 추가</button>
        <span className={styles.grow} />
        <button className="btn btn-primary" onClick={() => onSave(rows)}>저장</button>
      </div>
    </div>
  );
}

function BlocksEditor({ blocks, onSave }: { blocks: DayBlock[]; onSave: (b: Partial<DayBlock>[]) => void }) {
  const [rows, setRows] = useState<Partial<DayBlock>[]>(blocks);
  const set = (i: number, p: Partial<DayBlock>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <div className={styles.editorList}>
      <p className="muted">오늘 화면의 "오늘의 일과"가 이 시간대 위에 일정을 올려 보여 줍니다. 학교 시정표에 맞춰 고치세요.</p>
      {rows.map((r, i) => (
        <div key={i} className={styles.blockRow}>
          <input className="input" aria-label="시간대 이름" value={r.name ?? ""} placeholder="예: 오전 수업" onChange={(e) => set(i, { name: e.target.value })} />
          <input className="input" type="time" aria-label="시작" value={r.start ?? ""} onChange={(e) => set(i, { start: e.target.value })} />
          <span className="muted">–</span>
          <input className="input" type="time" aria-label="끝" value={r.end ?? ""} onChange={(e) => set(i, { end: e.target.value })} />
          <button className="btn btn-sm btn-ghost" disabled={rows.length <= 1} onClick={() => setRows(rows.filter((_, j) => j !== i))}>빼기</button>
        </div>
      ))}
      <div className={styles.editorFoot}>
        <button className="btn btn-sm" disabled={rows.length >= 8} onClick={() => setRows([...rows, { name: "", start: "17:00", end: "18:00" }])}>시간대 추가</button>
        <span className={styles.grow} />
        <button className="btn btn-primary" onClick={() => onSave(rows)}>저장</button>
      </div>
    </div>
  );
}

function SitesEditor({ data, onSave }: { data: Workspace["dashboards"]; onSave: (d: { types: string[]; items: Partial<DashboardEntry>[] }) => void }) {
  const [rows, setRows] = useState<(Partial<DashboardEntry> & { tagText?: string })[]>(data.items.map((i) => ({ ...i, tagText: i.tags.join(", ") })));
  const set = (i: number, p: Partial<DashboardEntry> & { tagText?: string }) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const types = [...new Set([...data.types, ...rows.map((r) => r.type ?? "")])].filter(Boolean);
  return (
    <div className={styles.editorList}>
      <p className="muted">주소는 https:// 로 시작해야 합니다. 분류를 새로 쓰면 대시보드에 새 묶음이 생깁니다.</p>
      <datalist id="site-types">{types.map((t) => <option key={t} value={t} />)}</datalist>
      {rows.map((r, i) => (
        <div key={i} className={styles.siteRow}>
          <input className="input" aria-label="사이트 이름" value={r.name ?? ""} placeholder="이름" onChange={(e) => set(i, { name: e.target.value })} />
          <input className="input" aria-label="주소" value={r.url ?? ""} placeholder="https://" onChange={(e) => set(i, { url: e.target.value })} />
          <input className="input" aria-label="분류" list="site-types" value={r.type ?? ""} placeholder="분류" onChange={(e) => set(i, { type: e.target.value })} />
          <input className="input" aria-label="태그" value={r.tagText ?? ""} placeholder="태그(쉼표로)" onChange={(e) => set(i, { tagText: e.target.value })} />
          <button className="btn btn-sm btn-ghost" onClick={() => setRows(rows.filter((_, j) => j !== i))}>빼기</button>
        </div>
      ))}
      <div className={styles.editorFoot}>
        <button className="btn btn-sm" onClick={() => setRows([...rows, { name: "", url: "", type: types[0] ?? "학교", tagText: "" }])}>사이트 추가</button>
        <span className={styles.grow} />
        <button className="btn btn-primary" onClick={() => onSave({ types, items: rows.map(({ tagText, ...r }) => ({ ...r, tags: (tagText ?? "").split(",").map((t) => t.trim()).filter(Boolean) })) })}>저장</button>
      </div>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import type { Order, OrderStepName } from "@/lib/types";
import styles from "./orders.module.css";

const LABEL: Record<OrderStepName, string> = {
  intake: "접수",
  meeting: "팀 회의",
  research: "자료 조사",
  work: "작업",
  review: "교차 검토",
  integrate: "보완·통합",
  final: "총괄 검토",
  report: "보고",
};
const STATUS: Record<Order["status"], string> = {
  received: "접수됨",
  running: "진행 중",
  reported: "보고 도착",
  finalized: "마무리",
  error: "오류",
};

export default function OrdersClient({ initialId }: { initialId: string | null }) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [sel, setSel] = useState<string | null>(initialId);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/orders", { cache: "no-store" });
    if (r.ok) setOrders((await r.json()) as Order[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // 진행 중인 지시가 있을 때만 3초마다 새로 읽음
  const active = orders.some((o) => o.status === "received" || o.status === "running");
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => void load(), 3000);
    return () => clearInterval(t);
  }, [active, load]);

  const cur = orders.find((o) => o.id === sel) ?? orders[0] ?? null;

  const act = async (action: "finalize" | "revise" | "continue") => {
    if (!cur) return;
    const r = await fetch(`/api/orders/${cur.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, note }),
    });
    const j = (await r.json().catch(() => ({}))) as { id?: string; error?: string };
    setMsg(r.ok ? (action === "finalize" ? "마무리했습니다." : "새로 접수했습니다.") : j.error ?? "실패");
    if (r.ok) {
      setNote("");
      if (j.id) setSel(j.id);
    }
    await load();
  };

  return (
    <div className={styles.page}>
      <section className="card">
        <h2>업무 지시 <small>머리글 명령창에 한 줄로 지시하면 AI 팀이 회의 → 조사 → 작성 → 검토 → 보고</small></h2>
        {orders.length === 0 && <div className="empty">아직 지시가 없습니다. 위 명령창에 지시를 넣어 보세요.</div>}
        <ul className={styles.list}>
          {orders.map((o) => {
            const done = o.steps.filter((s) => s.status === "done").length;
            return (
              <li key={o.id}>
                <button className={`${styles.row} ${cur?.id === o.id ? styles.on : ""}`} onClick={() => setSel(o.id)}>
                  <span className={`chip ${o.status === "reported" ? "chip-ok" : o.status === "error" ? "chip-warn" : ""}`}>{STATUS[o.status]}</span>
                  <strong>{o.title}</strong>
                  <span className="muted">{o.revision}판 · {done}/{o.steps.length}단계</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {cur && (
        <section className="card">
          <h2>
            {cur.title} <small>{cur.revision}판 · {STATUS[cur.status]}{cur.usedFallback ? " · 문장 틀 포함" : ""}</small>
          </h2>
          <p className="muted" style={{ marginTop: 0 }}>지시: {cur.instruction}</p>
          {cur.error && <p className="notice notice-warn">{cur.error}</p>}

          <ol className={styles.steps}>
            {cur.steps.map((s) => (
              <li key={s.name} className={styles[`s_${s.status}`]}>
                <details open={s.name === "report" && s.status === "done"}>
                  <summary>
                    <b>{LABEL[s.name]}</b> {s.by && <span className="muted">· {s.by}</span>}{" "}
                    <span className="muted">{s.status === "running" ? "진행 중…" : s.status === "pending" ? "대기" : s.status === "error" ? "오류" : ""}</span>
                  </summary>
                  {s.output && <pre className={styles.pre}>{s.output}</pre>}
                </details>
              </li>
            ))}
          </ol>

          {cur.outputFiles.length > 0 && (
            <div className={styles.files}>
              <b>결과물 폴더</b>
              <code>{cur.outputFolder}</code>
              <ul>
                {cur.outputFiles.map((f) => <li key={f}><code>{f.split(/[\\/]/).pop()}</code></li>)}
              </ul>
              <p className="muted">파일 탐색기에서 위 폴더를 열어 워드 문서를 확인하세요.</p>
            </div>
          )}

          {(cur.status === "reported" || cur.status === "error") && (
            <div className={styles.decide}>
              <textarea
                className="input"
                rows={2}
                placeholder="수정할 점 또는 이어서 할 일을 적으세요 (마무리는 비워도 됩니다)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <div className={styles.btns}>
                <button className="btn btn-primary" onClick={() => act("finalize")}>마무리</button>
                <button className="btn" disabled={!note.trim()} onClick={() => act("revise")}>수정 → {cur.revision + 1}판</button>
                <button className="btn" disabled={!note.trim()} onClick={() => act("continue")}>추가 진행</button>
              </div>
            </div>
          )}
          {msg && <p className="notice">{msg}</p>}
        </section>
      )}
    </div>
  );
}

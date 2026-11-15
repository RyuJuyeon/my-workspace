"use client";

import { useCallback, useEffect, useState } from "react";
import type { Approval, AuditEntry, Draft, EmailPayload, EventPayload, FileRecord, TrashPayload } from "@/lib/types";
import styles from "./confirm.module.css";

interface ListResponse {
  approvals: Approval[];
  trash: { id: string; title: string; collection: string }[];
  fileRecords: FileRecord[];
  drafts: Draft[];
  serverNow: string;
}

const KIND_NAME: Record<Approval["kind"], string> = {
  send_email: "메일 발송",
  save_draft: "메일 초안 저장",
  confirm_event: "일정 확정",
  move_to_trash: "휴지통 이동",
};
const STATUS_NAME: Record<Approval["status"], string> = {
  pending: "승인 대기",
  approved: "승인됨 · 실행 대기",
  executed: "실행됨",
  rejected: "반려",
  cancelled: "취소",
  expired: "만료(재승인 필요)",
  failed: "실행 안 함",
  acknowledged: "확인함(원 시스템 처리)",
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function post(url: string, data?: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  return { ok: res.ok, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

export default function ConfirmClient() {
  const [data, setData] = useState<ListResponse | null>(null);
  const [log, setLog] = useState<AuditEntry[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [clockSkew, setClockSkew] = useState(0);

  const load = useCallback(async () => {
    const [a, l] = await Promise.all([fetch("/api/approvals", { cache: "no-store" }), fetch("/api/audit", { cache: "no-store" })]);
    if (a.ok) {
      const d = (await a.json()) as ListResponse;
      setClockSkew(Date.parse(d.serverNow) - Date.now());
      setData(d);
    }
    if (l.ok) setLog((await l.json()) as AuditEntry[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // 30초 취소 창이 열린 건이 있을 때만 1초마다 시계를 돌리고, 시간이 되면 실행 관문을 부릅니다.
  const waiting = data?.approvals.filter((a) => a.status === "approved") ?? [];
  const hasWaiting = waiting.length > 0;
  useEffect(() => {
    if (!hasWaiting) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    const r = setInterval(async () => {
      const res = await post("/api/approvals/run-due");
      if (res.ok && Number(res.json.executed) > 0) await load();
    }, 5000);
    return () => {
      clearInterval(t);
      clearInterval(r);
    };
  }, [hasWaiting, load]);

  const run = async (fn: () => Promise<{ ok: boolean; json: Record<string, unknown> }>, done: string) => {
    const r = await fn();
    setMsg(r.ok ? done : String(r.json.error ?? "처리하지 못했습니다."));
    await load();
  };

  if (!data) return <div className="card">승인함을 여는 중…</div>;

  const pending = data.approvals.filter((a) => a.status === "pending");
  const history = data.approvals.filter((a) => a.status !== "pending" && a.status !== "approved");
  const pendingA = pending.filter((a) => a.grade === "A");
  const serverNow = now + clockSkew;

  return (
    <div className={styles.page}>
      <section className="card">
        <div className={styles.head}>
          <div>
            <h1 className={styles.title}>승인함</h1>
            <p className="muted">
              발송·삭제·확정은 여기서 승인한 것만 실행됩니다. 승인 후 24시간이 지나거나 내용이 바뀌면 실행하지 않습니다.
            </p>
          </div>
          <button
            className="btn btn-primary"
            disabled={selected.size === 0}
            onClick={() =>
              run(async () => {
                const r = await post("/api/approvals/batch", { ids: [...selected] });
                setSelected(new Set());
                return r;
              }, `A등급 ${selected.size}건 일괄 승인`)
            }
          >
            A등급 일괄 승인 ({selected.size})
          </button>
        </div>
        {pendingA.length > 0 && (
          <label className={styles.selectAll}>
            <input
              type="checkbox"
              checked={selected.size === pendingA.length}
              onChange={(e) => setSelected(e.target.checked ? new Set(pendingA.map((a) => a.id)) : new Set())}
            />
            A등급 모두 선택
          </label>
        )}
        {msg && <div className="notice" role="status">{msg}</div>}
      </section>

      {waiting.length > 0 && (
        <section className="card">
          <h2>실행 대기 <small>취소할 수 있는 시간</small></h2>
          {waiting.map((a) => {
            const left = a.executeAfter ? Math.max(0, Math.ceil((Date.parse(a.executeAfter) - serverNow) / 1000)) : 0;
            return (
              <div key={a.id} className={styles.waiting}>
                <span className={`chip grade grade-${a.grade}`}>{a.grade}</span>
                <strong>{a.title}</strong>
                <span className="muted">{left > 0 ? `${left}초 뒤 실행` : "곧 실행"}</span>
                <button className="btn btn-sm btn-warn" disabled={left <= 0}
                  onClick={() => run(() => post(`/api/approvals/${a.id}`, { action: "cancel" }), "실행을 취소했습니다")}>
                  취소
                </button>
              </div>
            );
          })}
        </section>
      )}

      <section className="card">
        <h2>승인 대기 <small>{pending.length}건</small></h2>
        {pending.length === 0 && <div className="empty">승인할 것이 없습니다.</div>}
        <div className={styles.cards}>
          {pending.map((a) => (
            <PendingCard
              key={a.id}
              a={a}
              checked={selected.has(a.id)}
              onCheck={(v) => {
                const s = new Set(selected);
                if (v) s.add(a.id);
                else s.delete(a.id);
                setSelected(s);
              }}
              run={run}
            />
          ))}
        </div>
      </section>

      <div className={styles.two}>
        <section className="card">
          <h2>휴지통 <small>영구 삭제 없음 · 복원 가능</small></h2>
          {data.trash.length === 0 && <div className="empty">비어 있습니다.</div>}
          <ul className={styles.plain}>
            {data.trash.map((t) => (
              <li key={t.id}>
                <span>{t.title}</span>
                <button className="btn btn-sm" onClick={() => run(() => post("/api/trash/restore", { id: t.id, collection: t.collection }), "복원했습니다")}>복원</button>
              </li>
            ))}
          </ul>
          {data.drafts.length > 0 && (
            <>
              <h2 style={{ marginTop: 16 }}>저장된 초안</h2>
              <ul className={styles.plain}>
                {data.drafts.map((d) => <li key={d.id}><span>{d.subject}</span></li>)}
              </ul>
            </>
          )}
        </section>

        <section className="card">
          <h2>처리 이력</h2>
          {history.length === 0 && <div className="empty">아직 없습니다.</div>}
          <ul className={styles.history}>
            {history.slice(0, 20).map((a) => (
              <li key={a.id}>
                <div>
                  <span className={`chip grade grade-${a.grade}`}>{a.grade}</span>{" "}
                  <strong>{a.title}</strong>
                </div>
                <div className="muted">
                  {STATUS_NAME[a.status]} · {KIND_NAME[a.kind]}
                  {a.result ? ` — ${a.result}` : ""}
                  {a.error ? ` — ${a.error}` : ""}
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="card">
        <h2>감사 로그 <small>누가 · 언제 · 무엇을 · 결과</small></h2>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr><th>시각</th><th>누가</th><th>무엇을</th><th>대상</th><th>결과</th></tr>
            </thead>
            <tbody>
              {log.slice(0, 40).map((e) => (
                <tr key={e.id}>
                  <td>{new Date(e.at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</td>
                  <td>{e.actor}</td>
                  <td>{e.action}</td>
                  <td>{e.target}</td>
                  <td>{e.result}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {log.length === 0 && <div className="empty">기록이 없습니다.</div>}
        </div>
      </section>
    </div>
  );
}

function PendingCard({
  a,
  checked,
  onCheck,
  run,
}: {
  a: Approval;
  checked: boolean;
  onCheck: (v: boolean) => void;
  run: (fn: () => Promise<{ ok: boolean; json: Record<string, unknown> }>, done: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(a.kind === "send_email");
  const isEmail = a.kind === "send_email" || a.kind === "save_draft";
  const [draft, setDraft] = useState<EmailPayload>(isEmail ? (a.payload as EmailPayload) : { to: "", subject: "", body: "" });
  const dirty = isEmail && JSON.stringify(draft) !== JSON.stringify(a.payload);
  const recipientMissing = isEmail && !EMAIL_RE.test(draft.to.trim());
  const approveDisabled = a.grade === "C" || dirty || recipientMissing;

  return (
    <article className={`${styles.pcard} ${styles[`g${a.grade}`]}`}>
      <div className={styles.pHead}>
        {a.grade === "A" && (
          <input type="checkbox" aria-label="일괄 승인 선택" checked={checked} onChange={(e) => onCheck(e.target.checked)} />
        )}
        <span className={`chip grade grade-${a.grade}`}>{a.grade}등급</span>
        <span className="chip">{KIND_NAME[a.kind]}</span>
        {a.sample && <span className="chip">예시</span>}
      </div>
      <h3 className={styles.pTitle}>{a.title}</h3>
      <p className={styles.reason}>{a.reason}</p>

      {a.grade !== "C" && (
        <button className={styles.toggle} onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? "내용 접기" : "내용 보기"}
        </button>
      )}

      {open && isEmail && a.grade !== "C" && (
        <div className={styles.form}>
          <label>
            받는 사람
            <input className="input" value={draft.to} placeholder="주소를 입력해야 승인할 수 있습니다"
              onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
          </label>
          <label>
            제목
            <input className="input" value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} />
          </label>
          <label>
            본문
            <textarea className="input" rows={6} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
          </label>
          {dirty && (
            <button className="btn" onClick={() => run(() => post(`/api/approvals/${a.id}`, { action: "edit", payload: draft }), "고친 내용을 저장했습니다")}>
              고친 내용 저장
            </button>
          )}
        </div>
      )}
      {open && a.kind === "confirm_event" && (
        <div className={styles.detail}>
          {(a.payload as EventPayload).title} · {new Date((a.payload as EventPayload).start).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}
        </div>
      )}
      {open && a.kind === "move_to_trash" && (
        <div className={styles.detail}>대상: {(a.payload as TrashPayload).targetTitle} (휴지통에서 복원할 수 있음)</div>
      )}

      <div className={styles.pActions}>
        {a.grade === "C" ? (
          <>
            <span className="notice notice-warn">앱에서 실행하지 않습니다. 원래 시스템에서 직접 처리하세요.</span>
            <button className="btn" onClick={() => run(() => post(`/api/approvals/${a.id}`, { action: "acknowledge" }), "확인 처리했습니다")}>확인함</button>
          </>
        ) : (
          <>
            <button className="btn btn-primary" disabled={approveDisabled}
              title={recipientMissing ? "받는 사람 주소가 필요합니다" : dirty ? "고친 내용을 먼저 저장하세요" : ""}
              onClick={() => run(() => post(`/api/approvals/${a.id}`, { action: "approve" }), a.kind === "send_email" ? "승인했습니다. 30초 안에 취소할 수 있습니다" : "승인하고 실행했습니다")}>
              승인
            </button>
            <button className="btn" onClick={() => run(() => post(`/api/approvals/${a.id}`, { action: "reject" }), "반려했습니다")}>반려</button>
            {recipientMissing && <span className="muted">받는 사람 주소가 비어 있어 승인할 수 없습니다.</span>}
            {dirty && <span className="muted">고친 내용을 저장해야 승인할 수 있습니다.</span>}
          </>
        )}
      </div>
    </article>
  );
}

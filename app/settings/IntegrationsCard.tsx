"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "./settings.module.css";

interface IntegrationsResponse {
  google: {
    configured: boolean;
    encryptionKey: boolean;
    writeEnabled: boolean;
    connected: boolean;
    account: string | null;
    scopes: string[];
    lastSyncAt: string | null;
    lastError: string | null;
    lastResult: string | null;
  };
  calendars: { id: string; name: string; primary: boolean }[];
  calendarMap: Record<string, { area: string; include: boolean; name: string }>;
  areas: { code: string; name: string }[];
  cronSecret: boolean;
  jobs: { name: string; label: string; schedule: string; lastRunAt: string | null; lastStatus: string | null; lastMessage: string | null }[];
}

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

export default function IntegrationsCard() {
  const [d, setD] = useState<IntegrationsResponse | null>(null);
  const [map, setMap] = useState<IntegrationsResponse["calendarMap"]>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch("/api/integrations", { cache: "no-store" });
    if (r.ok) {
      const j = (await r.json()) as IntegrationsResponse;
      setD(j);
      const m = { ...j.calendarMap };
      for (const c of j.calendars) if (!m[c.id]) m[c.id] = { area: j.areas.at(-1)?.code ?? "personal", include: c.primary, name: c.name };
      setMap(m);
    }
  }, []);

  useEffect(() => {
    void load();
    const q = new URLSearchParams(window.location.search);
    if (q.get("google") === "connected") setMsg("Google 연결이 끝났습니다. '지금 수집'을 눌러 보세요.");
    if (q.get("error")) setMsg(`연결 실패: ${q.get("error")}`);
  }, [load]);

  const post = async (body: unknown) => {
    setBusy(true);
    const r = await fetch("/api/integrations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = (await r.json().catch(() => ({}))) as { message?: string; error?: string; status?: string };
    setBusy(false);
    await load();
    return { ok: r.ok, j };
  };

  if (!d) return <section className="card">연동 상태를 불러오는 중…</section>;
  const g = d.google;
  const red = !g.configured || !g.encryptionKey || !g.connected || Boolean(g.lastError);

  return (
    <section className="card">
      <h2>
        연동 상태 <small>계정은 일부만 표시 · 토큰은 암호화 저장</small>
      </h2>
      {msg && <p className="notice">{msg}</p>}

      <div className={`${styles.integ} ${red ? styles.integRed : styles.integOk}`}>
        <div className={styles.integHead}>
          <strong>Google (캘린더 · Gmail)</strong>
          <span className={`chip ${g.connected && !g.lastError ? "chip-ok" : "chip-warn"}`}>
            {!g.configured ? "설정 필요" : !g.encryptionKey ? "암호화 키 없음" : g.connected ? (g.lastError ? "오류" : "연결됨") : "미연결"}
          </span>
        </div>
        <ul className={styles.plain}>
          <li><span>계정</span><span>{g.account ?? "—"}</span></li>
          <li><span>마지막 수집</span><span>{when(g.lastSyncAt)}</span></li>
          <li><span>결과</span><span className="muted">{g.lastResult ?? "—"}</span></li>
          {g.lastError && <li><span>마지막 오류</span><span className="notice-warn">{g.lastError}</span></li>}
          <li><span>쓰기(발송·일정 확정)</span><span>{g.writeEnabled ? "켜짐 — 승인한 것만" : "꺼짐(읽기만)"}</span></li>
        </ul>
        {!g.configured && (
          <p className="muted">
            Google Cloud 콘솔에서 OAuth 클라이언트를 만들고 <code>GOOGLE_CLIENT_ID</code>·<code>GOOGLE_CLIENT_SECRET</code>을
            <code>.env.local</code>에 직접 넣은 뒤 서버를 다시 켜세요. 순서는 <code>docs/13-연동가이드.md</code>에 있습니다.
          </p>
        )}
        <div className={styles.actionsRow}>
          {g.configured && g.encryptionKey && (
            <a className="btn btn-primary" href="/api/auth/google?purpose=connect">{g.connected ? "다시 연결" : "Google 연결"}</a>
          )}
          {g.connected && (
            <>
              <button className="btn" disabled={busy} onClick={async () => {
                const r = await post({ action: "sync" });
                setMsg(r.ok ? `수집: ${r.j.message ?? ""}` : r.j.error ?? "실패");
              }}>{busy ? "수집 중…" : "지금 수집"}</button>
              <button className="btn btn-warn" disabled={busy} onClick={async () => {
                await post({ action: "disconnect" });
                setMsg("연결을 끊었습니다(저장된 토큰 삭제).");
              }}>연결 끊기</button>
            </>
          )}
        </div>
      </div>

      {d.calendars.length > 0 && (
        <>
          <h3 className={styles.h3}>캘린더 매핑 — 어느 캘린더를 어느 영역으로</h3>
          <ul className={styles.plain}>
            {d.calendars.map((c) => (
              <li key={c.id}>
                <label style={{ display: "flex", gap: 6, alignItems: "center", minWidth: 0 }}>
                  <input type="checkbox" checked={map[c.id]?.include ?? false}
                    onChange={(e) => setMap({ ...map, [c.id]: { ...map[c.id], include: e.target.checked, name: c.name } })} />
                  <span>{c.name}{c.primary ? " (기본)" : ""}</span>
                </label>
                <select className="input" value={map[c.id]?.area} aria-label={`${c.name} 영역`}
                  onChange={(e) => setMap({ ...map, [c.id]: { ...map[c.id], area: e.target.value, name: c.name } })}>
                  {d.areas.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}
                </select>
              </li>
            ))}
          </ul>
          <button className="btn" onClick={async () => {
            const r = await post({ action: "calendarMap", calendarMap: map });
            setMsg(r.ok ? "캘린더 매핑을 저장했습니다." : "저장 실패");
          }}>매핑 저장</button>
        </>
      )}

      <h3 className={styles.h3}>예약 작업 {d.cronSecret ? "" : "· CRON_SECRET 없음(외부 호출 거절)"}</h3>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead><tr><th>작업</th><th>주기</th><th>마지막 실행</th><th>결과</th><th></th></tr></thead>
          <tbody>
            {d.jobs.map((j) => (
              <tr key={j.name}>
                <td>{j.label}</td>
                <td>{j.schedule}</td>
                <td>{when(j.lastRunAt)}</td>
                <td>{j.lastStatus === "error" ? "⚠ " : j.lastStatus === "skipped" ? "건너뜀 " : ""}{j.lastMessage ?? "—"}</td>
                <td>
                  <button className="btn btn-sm" disabled={busy} onClick={async () => {
                    const r = await post({ action: "runJob", job: j.name });
                    setMsg(`${j.label}: ${r.j.message ?? r.j.error ?? ""}`);
                  }}>지금</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">PC 서버(실행.bat)가 켜져 있으면 1분마다 자동으로 확인합니다.</p>
    </section>
  );
}

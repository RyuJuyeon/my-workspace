"use client";

import { useCallback, useEffect, useState } from "react";
import type { UsageSummary } from "@/lib/llm/budget";
import type { LlmUsage, Tier } from "@/lib/types";
import IntegrationsCard from "./IntegrationsCard";
import SamplesCard from "./SamplesCard";
import WorkspaceCard from "./WorkspaceCard";
import styles from "./settings.module.css";

interface SettingsResponse {
  mode: string;
  readiness: { hasKey: boolean; models: Record<Tier, boolean> };
  rule: { monthlyBudgetUsd: number; downgradeAt: number; stopAt: number };
  spent: number;
  ratio: number;
  usage: UsageSummary;
  recent: LlmUsage[];
}

const MODE_TEXT: Record<string, string> = {
  demo: "데모 — 서버를 끄면 사라집니다",
  local: "내 PC — data 폴더의 파일 하나에 저장",
  production: "클라우드 — Supabase 데이터베이스",
};
const usd = (v: number) => `$${v.toFixed(v < 1 ? 4 : 2)}`;

export default function SettingsClient() {
  const [s, setS] = useState<SettingsResponse | null>(null);
  const [budget, setBudget] = useState("");
  const [text, setText] = useState("");
  const [summary, setSummary] = useState<{ text: string; usedFallback: boolean; note: string | null; tier: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/settings", { cache: "no-store" });
    if (r.ok) {
      const d = (await r.json()) as SettingsResponse;
      setS(d);
      setBudget(String(d.rule.monthlyBudgetUsd));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (!s) return <div className="card">설정을 불러오는 중…</div>;

  const pct = Math.min(100, Math.round(s.ratio * 100));
  const maxDay = Math.max(1, ...s.usage.byDay.map((d) => d.calls));

  return (
    <div className={styles.page}>
      <SamplesCard />
      <WorkspaceCard />
      <div className={styles.two}>
        <section className="card">
          <h2>실행 모드</h2>
          <p className={styles.big}>{MODE_TEXT[s.mode] ?? s.mode}</p>
          <p className="muted">모드는 환경변수(.env.local)로 자동 선택됩니다. 운영 모드는 10단계에서 켭니다.</p>
        </section>
        <section className="card">
          <h2>AI 연결 상태 <small>값은 표시하지 않고 있음/없음만</small></h2>
          <ul className={styles.plain}>
            <li><span>ANTHROPIC_API_KEY</span><Badge on={s.readiness.hasKey} /></li>
            {(["FAST", "MAIN", "DEEP"] as Tier[]).map((t) => (
              <li key={t}><span>MODEL_{t}</span><Badge on={s.readiness.models[t]} /></li>
            ))}
          </ul>
          {!s.readiness.hasKey && (
            <p className="notice">키가 없어도 화면은 그대로 동작하고, AI 자리는 문장 틀로 채워집니다. 처음 2주는 키 없이 써 보세요.</p>
          )}
        </section>
      </div>

      <IntegrationsCard />

      <section className="card">
        <h2>이번 달 AI 사용량 <small>{s.usage.month}</small></h2>
        <div className={styles.budgetRow}>
          <div>
            <div className={styles.big}>{usd(s.spent)} <span className="muted">/ {usd(s.rule.monthlyBudgetUsd)}</span></div>
            <div className="muted">
              호출 {s.usage.calls}회 (문장 틀 {s.usage.fallbackCalls}회) · {Math.round(s.rule.downgradeAt * 100)}%에서 등급 낮춤, {Math.round(s.rule.stopAt * 100)}%에서 정지
            </div>
          </div>
          <form className={styles.budgetForm} onSubmit={async (e) => {
            e.preventDefault();
            const r = await fetch("/api/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ monthlyBudgetUsd: Number(budget) }) });
            setMsg(r.ok ? "예산을 저장했습니다." : "저장하지 못했습니다.");
            await load();
          }}>
            <label className="muted" htmlFor="budget">월 예산(USD)</label>
            <input id="budget" className="input" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} />
            <button className="btn">저장</button>
          </form>
        </div>
        <div className={styles.meter} aria-label={`예산 사용 ${pct}%`}>
          <div style={{ width: `${pct}%`, background: s.ratio >= s.rule.stopAt ? "var(--gradeC)" : s.ratio >= s.rule.downgradeAt ? "var(--gradeB)" : "var(--accent)" }} />
          <i style={{ left: `${s.rule.downgradeAt * 100}%` }} />
        </div>
        {msg && <p className="notice">{msg}</p>}

        <div className={styles.two}>
          <div>
            <h3 className={styles.h3}>날짜별 호출</h3>
            {s.usage.byDay.length === 0 ? <div className="empty">아직 호출이 없습니다.</div> : (
              <div className={styles.bars}>
                {s.usage.byDay.map((d) => (
                  <div key={d.date} className={styles.barCol} title={`${d.date}: ${d.calls}회, ${usd(d.usd)}`}>
                    <div style={{ height: `${(d.calls / maxDay) * 100}%` }} />
                    <span>{d.date.slice(8)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div>
            <h3 className={styles.h3}>목적별 비중</h3>
            {s.usage.byPurpose.length === 0 ? <div className="empty">아직 호출이 없습니다.</div> : (
              <ul className={styles.plain}>
                {s.usage.byPurpose.map((p) => (
                  <li key={p.purpose}>
                    <span>{p.purpose}</span>
                    <span className={styles.share}><i style={{ width: `${Math.round(p.share * 100)}%` }} /></span>
                    <span className="muted">{Math.round(p.share * 100)}% · {p.calls}회</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="muted">한 목적이 40%를 넘으면 그 지시문(prompts 폴더)을 다듬어 보세요.</p>
          </div>
        </div>
      </section>

      <section className="card">
        <h2>요약 시험 <small>FAST 등급 · 연락처는 자동으로 가려서 보냄</small></h2>
        <textarea className="input" style={{ width: "100%" }} rows={5} placeholder="공문·안내문 등 아무 글이나 붙여 넣으세요" value={text} onChange={(e) => setText(e.target.value)} />
        <div style={{ marginTop: 8 }}>
          <button className="btn btn-primary" disabled={busy || !text.trim()} onClick={async () => {
            setBusy(true);
            const r = await fetch("/api/llm/summarize", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) });
            setBusy(false);
            if (r.ok) setSummary(await r.json());
            await load();
          }}>{busy ? "요약 중…" : "요약하기"}</button>
        </div>
        {summary && (
          <div className={styles.result}>
            <pre>{summary.text}</pre>
            <div className="muted">{summary.usedFallback ? "문장 틀" : `AI · ${summary.tier}`}{summary.note ? ` · ${summary.note}` : ""}</div>
          </div>
        )}
      </section>

      <section className="card">
        <h2>최근 AI 호출 기록</h2>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>시각</th><th>목적</th><th>등급</th><th>토큰(입/출)</th><th>비용</th><th>비고</th></tr></thead>
            <tbody>
              {s.recent.map((u) => (
                <tr key={u.id}>
                  <td>{new Date(u.at).toLocaleTimeString("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit" })}</td>
                  <td>{u.purpose}</td>
                  <td>{u.tier}</td>
                  <td>{u.inputTokens}/{u.outputTokens}</td>
                  <td>{usd(u.costUsd)}</td>
                  <td>{u.note ?? (u.fallback ? "문장 틀" : "")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {s.recent.length === 0 && <div className="empty">기록이 없습니다.</div>}
        </div>
      </section>
    </div>
  );
}

function Badge({ on }: { on: boolean }) {
  return <span className={`chip ${on ? "chip-ok" : ""}`}>{on ? "있음" : "없음"}</span>;
}

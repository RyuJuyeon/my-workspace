"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "./settings.module.css";

interface Status {
  remaining: number;
  requested: number;
  sampleApprovals: number;
}

// 연습용 [예시] 자료를 한 번에 정리합니다. 바로 지우지 않고 승인함을 거칩니다.
export default function SamplesCard() {
  const [s, setS] = useState<Status | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch("/api/samples", { cache: "no-store" });
    if (r.ok) setS((await r.json()) as Status);
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (!s) return null;
  const nothing = s.remaining === 0 && s.sampleApprovals === 0;
  const allRequested = s.remaining > 0 && s.requested === s.remaining && s.sampleApprovals === 0;

  return (
    <section className="card">
      <h2>예시 자료 정리 <small>처음에 넣어 둔 [예시] 항목</small></h2>
      {nothing ? (
        <p className="muted">예시 자료가 모두 정리됐습니다. 이제 화면에는 실제 자료만 보입니다.</p>
      ) : (
        <>
          <p className="muted">
            남은 예시 항목 {s.remaining}개{s.sampleApprovals > 0 ? ` · 예시 승인 대기 ${s.sampleApprovals}건` : ""}.
            버튼을 누르면 항목마다 휴지통 이동 요청이 승인함에 생깁니다. 승인함에서 일괄 승인하면 옮겨지고, 휴지통에서 언제든 되돌릴 수 있습니다.
          </p>
          {msg && <p className="notice">{msg}</p>}
          <div className={styles.actionsRow}>
            {allRequested ? (
              <a className="btn btn-primary" href="/confirm">승인함에서 일괄 승인하기</a>
            ) : (
              <button className="btn btn-primary" disabled={busy} onClick={async () => {
                setBusy(true);
                const r = await fetch("/api/samples", { method: "POST" });
                const j = (await r.json().catch(() => ({}))) as { created?: number; rejected?: number; error?: string };
                setBusy(false);
                setMsg(r.ok
                  ? `휴지통 이동 요청 ${j.created ?? 0}건을 승인함에 만들었습니다${j.rejected ? ` (예시 승인 대기 ${j.rejected}건은 반려)` : ""}. 승인함에서 일괄 승인하세요.`
                  : j.error ?? "요청을 만들지 못했습니다.");
                await load();
              }}>{busy ? "요청 만드는 중…" : "예시 자료 정리 요청 만들기"}</button>
            )}
            {!allRequested && s.requested > 0 && <a className="btn" href="/confirm">승인함 열기</a>}
          </div>
        </>
      )}
    </section>
  );
}

"use client";

import Link from "next/link";
import { useState } from "react";
import styles from "./layout.module.css";

/** 머리글 명령창 — 한 줄 지시를 AI 팀에 넘깁니다. 바로 "접수됨"으로 응답합니다. */
export default function CommandBar() {
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<{ text: string; id?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className={styles.command}
      onSubmit={async (e) => {
        e.preventDefault();
        if (text.trim().length < 2) return;
        setBusy(true);
        const res = await fetch("/api/orders", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ instruction: text }),
        });
        const j = (await res.json().catch(() => ({}))) as { id?: string; error?: string; title?: string };
        setBusy(false);
        if (res.ok) {
          setText("");
          setMsg({ text: `접수됨: ${j.title ?? ""}`, id: j.id });
        } else setMsg({ text: j.error ?? "접수하지 못했습니다." });
        setTimeout(() => setMsg(null), 6000);
      }}
    >
      <label className="sr-only" htmlFor="cmd">AI 팀에 지시</label>
      <input
        id="cmd"
        className="input"
        placeholder="AI 팀에 지시 — 예: 다음 주 2학년 수행평가 안내문 초안"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button className="btn btn-primary" disabled={busy || text.trim().length < 2}>지시</button>
      {msg && (
        <span className={styles.cmdMsg} role="status">
          {msg.text} {msg.id && <Link href={`/orders?id=${msg.id}`}>보기</Link>}
        </span>
      )}
    </form>
  );
}

"use client";

import { useState } from "react";
import type { DashboardItem } from "@/lib/dashboards";
import styles from "./dashboards.module.css";

export default function DashboardsClient({ groups }: { groups: { type: string; items: DashboardItem[] }[] }) {
  const [tag, setTag] = useState<string | null>(null);
  const [embedded, setEmbedded] = useState<DashboardItem | null>(null);
  const tags = [...new Set(groups.flatMap((g) => g.items.flatMap((i) => i.tags)))];
  return (
    <div className={styles.page}>
      <section className="card">
        <h2>대시보드 모음 <small>config/dashboards.json 에서 추가·수정 · 대부분 새 창으로 열림</small></h2>
        <div className={styles.tags}>
          <button className={`chip ${tag === null ? "chip-ok" : ""}`} onClick={() => setTag(null)}>전체</button>
          {tags.map((t) => (
            <button key={t} className={`chip ${tag === t ? "chip-ok" : ""}`} onClick={() => setTag(t)}>{t}</button>
          ))}
        </div>
      </section>
      {groups.map((g) => {
        const items = g.items.filter((i) => !tag || i.tags.includes(tag));
        if (!items.length) return null;
        return (
          <section key={g.type} className="card">
            <h2>{g.type}</h2>
            <div className={styles.grid}>
              {items.map((i) => (
                <div key={i.name} className={`${styles.tile} ${i.url ? "" : styles.off}`}>
                  <strong>{i.name}</strong>
                  <span className="muted">{i.tags.join(" · ")}</span>
                  {i.note && <span className={styles.note}>{i.note}</span>}
                  <div className={styles.actions}>
                    {i.url ? (
                      <>
                        <a className="btn btn-sm btn-primary" href={i.url} target="_blank" rel="noopener noreferrer">새 창으로 열기</a>
                        {i.embed && <button className="btn btn-sm" onClick={() => setEmbedded(i)}>여기서 보기</button>}
                      </>
                    ) : (
                      <span className="muted">주소 미입력</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      })}
      {embedded && (
        <section className="card">
          <h2>{embedded.name} <button className="btn btn-sm" onClick={() => setEmbedded(null)}>닫기</button></h2>
          <iframe className={styles.frame} src={embedded.url} title={embedded.name} sandbox="allow-scripts allow-same-origin allow-forms allow-popups" />
          <p className="muted">화면이 비어 있으면 그 사이트가 끼워 보기를 막은 것입니다 — "새 창으로 열기"를 쓰세요.</p>
        </section>
      )}
    </div>
  );
}

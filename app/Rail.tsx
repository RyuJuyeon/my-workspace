"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import styles from "./layout.module.css";

const NAV = [
  { href: "/today", label: "오늘" },
  { href: "/confirm", label: "승인함" },
  { href: "/orders", label: "업무 지시" },
  { href: "/notes", label: "지식 노트" },
  { href: "/meal", label: "급식" },
  { href: "/dashboards", label: "대시보드" },
  { href: "/settings", label: "설정" },
];
const WEEK = ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"];

/** 칠판 모서리에 쓰는 날짜 — 브라우저에서 한국 시각으로 계산 */
function useKstToday() {
  const [d, setD] = useState<{ m: number; day: number; w: string } | null>(null);
  useEffect(() => {
    const tick = () => {
      const k = new Date(Date.now() + 9 * 3600_000);
      setD({ m: k.getUTCMonth() + 1, day: k.getUTCDate(), w: WEEK[k.getUTCDay()] });
    };
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, []);
  return d;
}

export default function Rail() {
  const path = usePathname();
  const d = useKstToday();
  return (
    <aside className={styles.rail}>
      <div className={styles.board} aria-label="오늘 날짜">
        {d ? (
          <>
            <span className={styles.boardDate}>{d.m}월 {d.day}일</span>
            <span className={styles.boardDay}>{d.w}</span>
          </>
        ) : (
          <span className={styles.boardDate}>&nbsp;</span>
        )}
      </div>
      <nav className={styles.nav} aria-label="주 메뉴">
        {NAV.map((n) => {
          const on = path === n.href || path.startsWith(`${n.href}/`);
          return (
            <Link key={n.href} href={n.href} className={on ? styles.navOn : undefined} aria-current={on ? "page" : undefined}>
              {n.label}
            </Link>
          );
        })}
      </nav>
      <p className={styles.railFoot}>나의 워크스페이스</p>
    </aside>
  );
}

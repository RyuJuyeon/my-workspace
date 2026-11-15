"use client";

import { useCallback, useEffect, useState } from "react";
import type { Meal } from "@/lib/meal";
import styles from "./meal.module.css";

interface MealResponse {
  school: string;
  homepage: string;
  from: string;
  to: string;
  today: string;
  meals: Meal[];
  allergens: Record<string, string>;
  keyed?: boolean;
  error?: string;
}

const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const label = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}(${WEEK[new Date(`${d}T00:00:00Z`).getUTCDay()]})`;

export default function MealClient() {
  const [date, setDate] = useState<string | null>(null);
  const [data, setData] = useState<MealResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [showAllergy, setShowAllergy] = useState(false);

  const load = useCallback(async (d: string | null) => {
    setLoading(true);
    const r = await fetch(`/api/meal${d ? `?date=${d}` : ""}`, { cache: "no-store" });
    if (r.ok) setData((await r.json()) as MealResponse);
    setLoading(false);
  }, []);
  useEffect(() => { void load(date); }, [date, load]);

  if (!data) return <div className="card">{loading ? "급식을 불러오는 중…" : "급식을 불러오지 못했습니다."}</div>;

  const days = Array.from({ length: 5 }, (_, i) => addDays(data.from, i));
  const todays = data.meals.filter((m) => m.date === data.today);
  const isThisWeek = data.today >= data.from && data.today <= data.to;

  return (
    <div className={styles.page}>
      <section className="card">
        <div className={styles.head}>
          <div>
            <h1 className={styles.title}>{data.school} 급식</h1>
            <p className="muted">{label(data.from)} ~ {label(data.to)} · 출처: 나이스 교육정보 개방 포털</p>
          </div>
          <div className={styles.nav}>
            <button className="btn" onClick={() => setDate(addDays(data.from, -7))}>← 지난주</button>
            <button className="btn" disabled={isThisWeek} onClick={() => setDate(null)}>이번 주</button>
            <button className="btn" onClick={() => setDate(addDays(data.from, 7))}>다음 주 →</button>
            <label className={styles.toggle}>
              <input type="checkbox" checked={showAllergy} onChange={(e) => setShowAllergy(e.target.checked)} /> 알레르기 표시
            </label>
          </div>
        </div>
        {data.error && (
          <p className="notice notice-warn">
            {data.error} <a href={data.homepage} target="_blank" rel="noopener noreferrer">학교 홈페이지에서 보기</a>
          </p>
        )}
      </section>

      {isThisWeek && (
        <section className={`card ${styles.today}`}>
          <h2>오늘 <small>{label(data.today)}</small></h2>
          {todays.length === 0 ? (
            <div className="empty">{loading ? "불러오는 중…" : "오늘은 급식 정보가 없습니다(주말·방학·휴업일 등)."}</div>
          ) : (
            <div className={styles.todayGrid}>
              {todays.map((m) => <MealCard key={m.type} meal={m} big showAllergy={showAllergy} allergens={data.allergens} />)}
            </div>
          )}
        </section>
      )}

      <section className="card">
        <h2>{isThisWeek ? "이번 주 식단" : data.today < data.from && data.from <= addDays(data.today, 2) ? "다가오는 주 식단" : "식단"}</h2>
        <div className={styles.week}>
          {days.map((d) => {
            const meals = data.meals.filter((m) => m.date === d);
            return (
              <div key={d} className={`${styles.day} ${d === data.today ? styles.isToday : ""}`}>
                <div className={styles.dayHead}>{label(d)}{d === data.today && <span className="chip chip-ok">오늘</span>}</div>
                {meals.length === 0 ? <div className="muted">정보 없음</div> : meals.map((m) => (
                  <MealCard key={m.type} meal={m} showAllergy={showAllergy} allergens={data.allergens} />
                ))}
              </div>
            );
          })}
        </div>
      </section>

      {showAllergy && (
        <section className="card">
          <h2>알레르기 번호</h2>
          <div className={styles.legend}>
            {Object.entries(data.allergens).map(([n, name]) => <span key={n} className="chip">{n} {name}</span>)}
          </div>
        </section>
      )}
    </div>
  );
}

function MealCard({ meal, big, showAllergy, allergens }: { meal: Meal; big?: boolean; showAllergy: boolean; allergens: Record<string, string> }) {
  return (
    <div className={`${styles.meal} ${big ? styles.big : ""}`}>
      <div className={styles.mealHead}>
        <strong>{meal.type}</strong>
        {meal.calories && <span className="muted">{meal.calories}</span>}
      </div>
      <ul>
        {meal.dishes.map((d, i) => (
          <li key={i}>
            {d.name}
            {showAllergy && d.allergens.length > 0 && (
              <span className={styles.allergy} title={d.allergens.map((n) => allergens[n]).join(", ")}>
                {d.allergens.join(".")}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

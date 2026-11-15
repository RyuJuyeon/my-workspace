"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { InboxItem, InboxKind, TodayState } from "@/lib/today";
import type { Area, Task } from "@/lib/types";
import styles from "./today.module.css";

type Tab = "all" | InboxKind | "today" | "held";

const TABS: { key: Tab; label: string }[] = [
  { key: "all", label: "전체" },
  { key: "reply", label: "답장" },
  { key: "approval", label: "승인" },
  { key: "event", label: "일정" },
  { key: "task", label: "마감" },
  { key: "today", label: "오늘 할 일" },
  { key: "held", label: "보류" },
];

const MODE_NAME: Record<string, string> = { demo: "데모 모드", local: "내 PC에 저장", production: "클라우드 저장" };
const POLL_MS = 60_000;

type Res = { ok: boolean; json: Record<string, unknown> };
async function send(url: string, method: string, data?: unknown): Promise<Res> {
  const res = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  return { ok: res.ok, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}
const post = (url: string, data?: unknown) => send(url, "POST", data);

interface EventDraft {
  id?: string;
  title: string;
  area: string;
  date: string;
  start: string;
  end: string;
}

export default function TodayClient() {
  const [state, setState] = useState<TodayState | null>(null);
  const [tasks, setTasks] = useState<Record<string, Task>>({});
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("all");
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editTask, setEditTask] = useState<string | null>(null);
  const [eventDraft, setEventDraft] = useState<EventDraft | null>(null);
  const [narrative, setNarrative] = useState<{ text: string; fallback: boolean } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/state/today", { cache: "no-store" });
      if (!res.ok) throw new Error();
      const s = (await res.json()) as TodayState;
      setState(s);
      setTasks(Object.fromEntries([...s.inboxTasks, ...s.todayTasks].map((t) => [t.id, t])));
      setError(null);
    } catch {
      setError("화면 정보를 불러오지 못했습니다. 실행.bat 창이 켜져 있는지 확인하세요.");
    }
  }, []);

  // 폴링: 간격 고정, 의존성 배열 고정 → 응답마다 다시 도는 일이 없습니다.
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  const say = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3200);
  };

  const act = async (key: string, fn: () => Promise<Res>, done: string) => {
    setBusy(key);
    const r = await fn();
    setBusy(null);
    say(r.ok ? done : String(r.json.error ?? "처리하지 못했습니다."));
    await load();
    return r.ok;
  };

  const areaOf = useMemo(() => {
    const map = new Map((state?.areas ?? []).map((a) => [a.code, a]));
    return (code: string) => map.get(code);
  }, [state?.areas]);

  if (!state) return <div className="card">{error ?? "오늘 화면을 준비하는 중…"}</div>;

  const m = state.metrics;
  const deferKind = (it: InboxItem) => (it.kind === "reply" ? "message" : it.kind === "event" ? "event" : "task");
  const items: InboxItem[] =
    tab === "all" ? state.inbox : tab === "held" ? state.held : tab === "today" ? [] : state.inbox.filter((i) => i.kind === tab);
  const countOf = (t: Tab) =>
    t === "all" ? state.inbox.length : t === "held" ? state.held.length : t === "today" ? state.todayTasks.filter((x) => x.status === "todo").length : state.inbox.filter((i) => i.kind === t).length;
  const goto = (t: Tab) => {
    setTab(t);
    document.getElementById("inbox")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const newEvent = (date = state.date): EventDraft => ({ title: "", area: state.areas[0]?.code ?? "", date, start: "09:00", end: "09:50" });

  const DeferButtons = ({ k, kind, id }: { k: string; kind: string; id: string }) => (
    <>
      {[1, 3, 7].map((d) => (
        <button key={d} className="btn btn-sm" disabled={busy === k}
          onClick={() => act(k, () => post("/api/defer", { kind, id, action: "extend", days: d }), `${d}일 뒤로 미뤘습니다`)}>
          +{d}일
        </button>
      ))}
      <button className="btn btn-sm" disabled={busy === k}
        onClick={() => act(k, () => post("/api/defer", { kind, id, action: "hold" }), "보류했습니다")}>
        보류
      </button>
    </>
  );

  return (
    <div className={styles.page}>
      {/* ① 오늘 */}
      <section className={styles.hero}>
        <div className={styles.heroHead}>
          <h1 className={styles.greet}>{state.greeting}</h1>
          <span className={styles.mode}>{MODE_NAME[state.mode] ?? state.mode} · {state.ai.ready ? "AI 연결됨" : "AI 키 없음(문장 틀)"}</span>
        </div>
        <div className={styles.tally} role="group" aria-label="오늘 숫자">
          <button onClick={() => goto("approval")}><b>{m.pendingApprovals}</b><span>승인 대기</span></button>
          <button onClick={() => goto("reply")}><b>{m.needsReply}</b><span>답장 필요</span></button>
          <button onClick={() => goto("task")} className={m.overdue ? styles.red : ""}><b>{m.overdue}</b><span>밀린 일</span></button>
          <button onClick={() => goto("task")}><b>{m.dueSoon}</b><span>마감 임박</span></button>
        </div>
        <TodayMeal />
        <AddTask areas={state.areas} onAdded={async (title) => { say(`추가했습니다: ${title}`); await load(); }} />
      </section>

      {/* ② 처리할 업무 | 오늘의 일과 */}
      <div className={styles.split}>
        <section className="card" id="inbox">
          <h2>처리할 업무 <small>미루기·보류는 바로 반영되고, 보내기·지우기는 승인함을 거칩니다</small></h2>
          <div className={styles.tabs} role="tablist">
            {TABS.map((t) => (
              <button key={t.key} role="tab" aria-selected={tab === t.key}
                className={`${styles.tab} ${tab === t.key ? styles.tabOn : ""}`} onClick={() => setTab(t.key)}>
                {t.label}<span>{countOf(t.key)}</span>
              </button>
            ))}
          </div>

          {tab === "today" ? (
            <ul className={styles.list}>
              {state.todayTasks.length === 0 && <li className="empty">오늘 잡힌 할 일이 없습니다. 위에서 추가해 보세요.</li>}
              {state.todayTasks.map((t) => {
                const a = areaOf(t.area);
                if (editTask === t.id) {
                  return (
                    <li key={t.id} className={styles.item}>
                      <TaskEditor task={t} areas={state.areas} onCancel={() => setEditTask(null)}
                        onSave={async (patch) => { if (await act(t.id, () => send(`/api/tasks/${t.id}`, "PATCH", patch), "고쳤습니다")) setEditTask(null); }} />
                    </li>
                  );
                }
                return (
                  <li key={t.id} className={styles.item}>
                    <label className={styles.check}>
                      <input type="checkbox" checked={t.status === "done"} disabled={busy === t.id}
                        onChange={(e) => act(t.id, () => send(`/api/tasks/${t.id}`, "PATCH", { done: e.target.checked }), e.target.checked ? "끝냈습니다" : "다시 할 일로 돌렸습니다")} />
                      <span className={t.status === "done" ? styles.doneText : styles.itemTitle}>{t.title}</span>
                    </label>
                    <div className={styles.meta}>
                      {a && <span className="chip"><i className="dot" style={{ background: a.color }} />{a.name}</span>}
                      {t.due && <span className={`chip ${t.due < state.date && t.status === "todo" ? "chip-warn" : ""}`}>마감 {t.due.slice(5).replace("-", "/")}</span>}
                      {t.priority === 1 && <span className="chip chip-yellow">중요</span>}
                    </div>
                    {t.status === "todo" && (
                      <div className={styles.actions}>
                        <button className="btn btn-sm" onClick={() => setEditTask(t.id)}>고치기</button>
                        <DeferButtons k={t.id} kind="task" id={t.id} />
                        <button className="btn btn-sm btn-warn" disabled={busy === t.id}
                          onClick={() => act(t.id, () => post(`/api/tasks/${t.id}/trash`), "지우기를 승인함에 올렸습니다")}>지우기…</button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className={styles.list}>
              {items.length === 0 && <li className="empty">처리할 것이 없습니다.</li>}
              {items.map((it) => {
                const a = areaOf(it.area);
                const k = it.key;
                const task = it.kind === "task" ? tasks[it.id] : undefined;
                if (task && editTask === task.id) {
                  return (
                    <li key={k} className={styles.item}>
                      <TaskEditor task={task} areas={state.areas} onCancel={() => setEditTask(null)}
                        onSave={async (patch) => { if (await act(k, () => send(`/api/tasks/${task.id}`, "PATCH", patch), "고쳤습니다")) setEditTask(null); }} />
                    </li>
                  );
                }
                return (
                  <li key={k} className={styles.item}>
                    <div className={styles.itemHead}>
                      {it.grade ? (
                        <span className={`chip grade grade-${it.grade}`}>{it.badge}</span>
                      ) : (
                        it.badge && <span className={`chip ${it.badge === "밀린 일" ? "chip-warn" : it.badge === "답장 필요" ? "chip-yellow" : ""}`}>{it.badge}</span>
                      )}
                      <strong className={styles.itemTitle}>{it.title}</strong>
                    </div>
                    {it.sub && <div className={styles.sub}>{it.sub}</div>}
                    {a && <div className={styles.meta}><span className="chip"><i className="dot" style={{ background: a.color }} />{a.name}</span></div>}
                    <div className={styles.actions}>
                      {it.kind === "approval" ? (
                        <Link href="/confirm" className="btn btn-sm btn-primary">승인함에서 검토</Link>
                      ) : tab === "held" ? (
                        <button className="btn btn-sm" disabled={busy === k}
                          onClick={() => act(k, () => post("/api/defer", { kind: deferKind(it), id: it.id, action: "unhold" }), "되살렸습니다")}>되살리기</button>
                      ) : (
                        <>
                          {it.canDraft && (
                            <button className="btn btn-sm btn-primary" disabled={busy === k}
                              onClick={() => act(k, () => post(`/api/messages/${it.id}/draft`), "답장 초안을 승인함에 올렸습니다")}>답장 초안 만들기</button>
                          )}
                          {task && <button className="btn btn-sm" onClick={() => setEditTask(task.id)}>고치기</button>}
                          {it.kind === "event" && (() => {
                            const ev = state.schedule.events.find((e) => e.id === it.id);
                            return ev && ev.source !== "google" ? (
                              <button className="btn btn-sm" onClick={() => { setEventDraft({ id: ev.id, title: ev.title, area: ev.area, date: ev.date, start: ev.start, end: ev.end }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>고치기</button>
                            ) : null;
                          })()}
                          <DeferButtons k={k} kind={deferKind(it)} id={it.id} />
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="card">
          <h2>
            오늘의 일과 <small>지금 {state.now}</small>
            <button className="btn btn-sm" style={{ marginLeft: "auto" }} onClick={() => setEventDraft(newEvent())}>일정 추가</button>
          </h2>
          {eventDraft && (
            <EventEditor draft={eventDraft} areas={state.areas} onCancel={() => setEventDraft(null)}
              onSave={async (d) => {
                const ok = await act("event", () => (d.id ? send(`/api/events/${d.id}`, "PATCH", d) : post("/api/events", d)), d.id ? "일정을 고쳤습니다" : "일정을 추가했습니다");
                if (ok) setEventDraft(null);
              }}
              onTrash={eventDraft.id ? async () => {
                const ok = await act("event", () => post(`/api/events/${eventDraft.id}/trash`), "일정 지우기를 승인함에 올렸습니다");
                if (ok) setEventDraft(null);
              } : undefined} />
          )}
          <Timeline state={state} areaColor={(c) => areaOf(c)?.color ?? "#999"}
            onEdit={(e) => e.source === "google" ? say("구글 캘린더 일정은 구글 캘린더에서 고쳐 주세요") : setEventDraft({ id: e.id, title: e.title, area: e.area, date: e.date, start: e.start, end: e.end })} />
        </section>
      </div>

      {/* ③ 영역 보드 */}
      <section className="card">
        <h2>영역별 진행 <small>남은 할 일과 끝낸 비율</small></h2>
        <div className={styles.areas}>
          {state.areaBoard.map((a) => (
            <div key={a.code} className={styles.area}>
              <div className={styles.areaHead}>
                <i className="dot" style={{ background: a.color }} />
                <strong>{a.name}</strong>
                <span className={styles.areaOpen}>{a.open}</span>
              </div>
              <div className={styles.bar} aria-label={`진행률 ${a.progress}%`}>
                <div style={{ width: `${a.progress}%`, background: a.color }} />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ④ 메시지·승인함·일정 */}
      <div className={styles.three}>
        <section className="card">
          <h2>들어온 메시지</h2>
          {state.hub.messagesByChannel.length === 0 ? (
            <div className="empty">열린 메시지가 없습니다.</div>
          ) : (
            <ul className={styles.plain}>
              {state.hub.messagesByChannel.map((c) => <li key={c.channel}><span>{c.channel}</span><b>{c.count}</b></li>)}
            </ul>
          )}
        </section>
        <section className="card">
          <h2>승인함</h2>
          <ul className={styles.plain}>
            {state.hub.approvalsByGrade.map((g) => (
              <li key={g.grade}>
                <span><span className={`chip grade grade-${g.grade}`}>{g.grade}</span> {g.grade === "A" ? "한꺼번에 승인 가능" : g.grade === "B" ? "하나씩 검토" : "원래 시스템에서 직접"}</span>
                <b>{g.count}</b>
              </li>
            ))}
          </ul>
          <Link href="/confirm" className="btn btn-primary">승인함 열기</Link>
        </section>
        <section className="card">
          <h2>다가오는 일정 <small>7일</small></h2>
          {state.hub.upcoming.length === 0 ? (
            <div className="empty">7일 안에 일정이 없습니다.</div>
          ) : (
            <ul className={styles.plain}>
              {state.hub.upcoming.map((e) => (
                <li key={e.id}>
                  <button className={styles.linkish} onClick={() => e.source === "google" ? say("구글 캘린더 일정은 구글 캘린더에서 고쳐 주세요") : setEventDraft({ id: e.id, title: e.title, area: e.area, date: e.date, start: e.time, end: e.end })}>{e.title}</button>
                  <span className="muted">{e.date.slice(5).replace("-", "/")} {e.time}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* ⑤ 오늘의 성과 */}
      <section className="card">
        <h2>오늘의 성과 <small>숫자는 코드가 세고, AI는 문장으로만 옮깁니다</small></h2>
        <div className={styles.metrics}>
          <div><b>{m.executionRate}<em>%</em></b><span>실행률 · {m.done}/{m.planned}</span></div>
          <div><b>{m.processed}</b><span>처리한 일</span></div>
          <div className={m.overdue ? styles.red : ""}><b>{m.overdue}</b><span>밀린 일</span></div>
          <div><b>{m.pendingApprovals}</b><span>승인 대기</span></div>
        </div>
        <div className={styles.narrate}>
          <button className="btn" disabled={busy === "narrate"}
            onClick={async () => {
              setBusy("narrate");
              const r = await post("/api/today/narrate");
              setBusy(null);
              if (r.ok) setNarrative({ text: String(r.json.text), fallback: Boolean(r.json.usedFallback) });
            }}>
            {busy === "narrate" ? "정리하는 중…" : "오늘 한 줄로 정리"}
          </button>
          {narrative && <p>{narrative.text} {narrative.fallback && <span className="chip">문장 틀</span>}</p>}
        </div>
      </section>

      {toast && <div className={styles.toast} role="status">{toast}</div>}
    </div>
  );
}

function TaskEditor({ task, areas, onSave, onCancel }: { task: Task; areas: Area[]; onSave: (p: { title: string; area: string; due: string | null; priority: number }) => void; onCancel: () => void }) {
  const [title, setTitle] = useState(task.title);
  const [area, setArea] = useState(task.area);
  const [due, setDue] = useState(task.due ?? "");
  const [important, setImportant] = useState(task.priority === 1);
  return (
    <form className={styles.editor} onSubmit={(e) => { e.preventDefault(); onSave({ title, area, due: due || null, priority: important ? 1 : 2 }); }}>
      <input className="input" aria-label="제목" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
      <div className={styles.editorRow}>
        <select className="input" aria-label="영역" value={area} onChange={(e) => setArea(e.target.value)}>
          {areas.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}
        </select>
        <input className="input" type="date" aria-label="마감일" value={due} onChange={(e) => setDue(e.target.value)} />
        <label className={styles.inlineCheck}><input type="checkbox" checked={important} onChange={(e) => setImportant(e.target.checked)} /> 중요</label>
        <span className={styles.grow} />
        <button type="button" className="btn btn-sm btn-ghost" onClick={onCancel}>취소</button>
        <button className="btn btn-sm btn-primary" disabled={!title.trim()}>저장</button>
      </div>
    </form>
  );
}

function EventEditor({ draft, areas, onSave, onCancel, onTrash }: { draft: EventDraft; areas: Area[]; onSave: (d: EventDraft) => void; onCancel: () => void; onTrash?: () => void }) {
  const [d, setD] = useState(draft);
  useEffect(() => setD(draft), [draft]);
  return (
    <form className={`${styles.editor} ${styles.eventEditor}`} onSubmit={(e) => { e.preventDefault(); onSave(d); }}>
      <input className="input" placeholder="일정 제목 (예: 3학년 학부모 상담)" aria-label="일정 제목" value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} autoFocus />
      <div className={styles.editorRow}>
        <input className="input" type="date" aria-label="날짜" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} />
        <input className="input" type="time" aria-label="시작" value={d.start} onChange={(e) => setD({ ...d, start: e.target.value })} />
        <span className="muted">–</span>
        <input className="input" type="time" aria-label="끝" value={d.end} onChange={(e) => setD({ ...d, end: e.target.value })} />
        <select className="input" aria-label="영역" value={d.area} onChange={(e) => setD({ ...d, area: e.target.value })}>
          {areas.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}
        </select>
      </div>
      <div className={styles.editorRow}>
        {onTrash && <button type="button" className="btn btn-sm btn-warn" onClick={onTrash}>지우기…</button>}
        <span className={styles.grow} />
        <button type="button" className="btn btn-sm btn-ghost" onClick={onCancel}>취소</button>
        <button className="btn btn-sm btn-primary" disabled={!d.title.trim()}>{d.id ? "저장" : "추가"}</button>
      </div>
    </form>
  );
}

/** 오늘 급식 한 줄 — 따로 불러와서 실패해도 오늘 화면은 그대로 */
function TodayMeal() {
  const [line, setLine] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/meal?today=1", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { meals?: { type: string; dishes: { name: string }[] }[]; error?: string } | null) => {
        if (!alive || !d || d.error) return;
        const lunch = d.meals?.find((m) => m.type.includes("중")) ?? d.meals?.[0];
        setLine(lunch ? `${lunch.type} ${lunch.dishes.map((x) => x.name).join(", ")}` : "오늘은 급식이 없습니다");
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);
  if (!line) return null;
  return <Link href="/meal" className={styles.meal}>{line}</Link>;
}

function AddTask({ areas, onAdded }: { areas: Area[]; onAdded: (title: string) => Promise<void> }) {
  const [title, setTitle] = useState("");
  const [area, setArea] = useState(areas[0]?.code ?? "");
  const [due, setDue] = useState("");
  const [saving, setSaving] = useState(false);
  return (
    <form className={styles.add}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim()) return;
        setSaving(true);
        const r = await post("/api/tasks", { title, area, due: due || undefined });
        setSaving(false);
        if (r.ok) {
          const t = title;
          setTitle("");
          setDue("");
          await onAdded(t);
        }
      }}>
      <label className="sr-only" htmlFor="new-task">새 할 일</label>
      <input id="new-task" className="input" placeholder="할 일 추가 — 예: 3반 수행평가 채점" value={title} onChange={(e) => setTitle(e.target.value)} />
      <select className="input" aria-label="영역" value={area} onChange={(e) => setArea(e.target.value)}>
        {areas.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}
      </select>
      <input className="input" type="date" aria-label="마감일" value={due} onChange={(e) => setDue(e.target.value)} />
      <button className="btn btn-primary" disabled={saving || !title.trim()}>추가</button>
    </form>
  );
}

type SchedEvent = TodayState["schedule"]["events"][number];

function Timeline({ state, areaColor, onEdit }: { state: TodayState; areaColor: (code: string) => string; onEdit: (e: SchedEvent) => void }) {
  const inBlock = (t: string, b: { start: string; end: string }) => t >= b.start && t < b.end;
  const rows = state.schedule.blocks.map((b) => ({
    block: b,
    events: state.schedule.events.filter((e) => inBlock(e.start, b)),
    done: state.schedule.doneTasks.filter((d) => inBlock(d.at, b)),
    now: inBlock(state.now, b),
  }));
  const placed = new Set(rows.flatMap((r) => [...r.events.map((e) => e.id), ...r.done.map((d) => d.id)]));
  const otherEvents = state.schedule.events.filter((e) => !placed.has(e.id));
  const otherDone = state.schedule.doneTasks.filter((d) => !placed.has(d.id));

  const EventRow = ({ e }: { e: SchedEvent }) => (
    <button className={styles.slot} onClick={() => onEdit(e)} title={e.source === "google" ? "구글 캘린더 일정" : "눌러서 고치기"}>
      <span className={styles.time}>{e.start}</span>
      <i className="dot" style={{ background: areaColor(e.area) }} />
      <span className={styles.slotTitle}>{e.title}</span>
    </button>
  );

  return (
    <div className={styles.timeline}>
      {rows.map((r) => (
        <div key={r.block.code} className={`${styles.block} ${r.now ? styles.blockNow : ""}`}>
          <div className={styles.blockHead}>
            <strong>{r.block.name}</strong>
            <span className={styles.blockTime}>{r.block.start}–{r.block.end}</span>
            {r.now && <span className="chip chip-yellow">지금</span>}
          </div>
          {r.events.length === 0 && r.done.length === 0 && <div className={styles.blockEmpty}>비어 있음</div>}
          {r.events.map((e) => <EventRow key={e.id} e={e} />)}
          {r.done.map((d) => (
            <div key={d.id} className={`${styles.slot} ${styles.slotDone}`}>
              <span className={styles.time}>{d.at}</span><span>✓ {d.title}</span>
            </div>
          ))}
        </div>
      ))}
      {(otherEvents.length > 0 || otherDone.length > 0) && (
        <div className={styles.block}>
          <div className={styles.blockHead}><strong>그 밖의 시간</strong></div>
          {otherEvents.map((e) => <EventRow key={e.id} e={e} />)}
          {otherDone.map((d) => (
            <div key={d.id} className={`${styles.slot} ${styles.slotDone}`}>
              <span className={styles.time}>{d.at}</span><span>✓ {d.title}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

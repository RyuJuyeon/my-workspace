// 데이터 모델 — docs/05-데이터모델.md 와 supabase/schema.sql 이 같은 모양을 따릅니다.

export type AreaCode = string;

export interface Area {
  code: AreaCode;
  name: string;
  color: string;
  description: string;
}

export type TaskStatus = "todo" | "done" | "held" | "trashed";

export interface Task {
  id: string;
  area: AreaCode;
  title: string;
  type: "task" | "deadline";
  status: TaskStatus;
  priority: 1 | 2 | 3; // 1 = 높음
  due: string | null; // YYYY-MM-DD (한국 날짜)
  plannedFor: string | null; // 오늘 할 일로 잡은 날짜
  createdAt: string; // ISO
  completedAt: string | null;
  sample?: boolean;
}

export interface CalendarEvent {
  id: string;
  area: AreaCode;
  title: string;
  start: string; // ISO
  end: string; // ISO
  source: "manual" | "google" | "approval";
  status: "confirmed" | "tentative" | "trashed";
  hiddenUntil: string | null; // YYYY-MM-DD, 연장으로 숨김
  sample?: boolean;
}

export interface Message {
  id: string;
  channel: "mail" | "kakao" | "sms" | "call" | "groupware";
  fromName: string; // 이름만 저장(주소·번호 저장 안 함)
  replyTo: string | null; // 답장 받을 주소: AI 입력에는 절대 넣지 않음
  subject: string;
  summary: string; // 200자 이하
  needsReply: boolean;
  area: AreaCode;
  receivedAt: string;
  purgeAt: string; // 이 날짜가 지나면 정리 대상
  hiddenUntil: string | null;
  status: "open" | "held" | "done" | "trashed";
  sensitive?: boolean; // 민감 표시 → AI 입력 제외
  sample?: boolean;
}

export type ApprovalKind = "send_email" | "save_draft" | "confirm_event" | "move_to_trash";
export type Grade = "A" | "B" | "C";
export type ApprovalStatus =
  | "pending"
  | "approved" // 승인됨, 실행 대기(메일은 30초 취소 창)
  | "executed"
  | "rejected"
  | "cancelled"
  | "expired"
  | "failed"
  | "acknowledged"; // C등급: 확인만 함

export interface EmailPayload {
  to: string;
  subject: string;
  body: string;
  sourceMessageId?: string;
}
export interface EventPayload {
  area: AreaCode;
  title: string;
  start: string;
  end: string;
}
export interface TrashPayload {
  collection: "tasks" | "events" | "messages" | "notes";
  targetId: string;
  targetTitle: string;
}
export type ApprovalPayload = EmailPayload | EventPayload | TrashPayload;

export interface Approval {
  id: string;
  grade: Grade;
  kind: ApprovalKind;
  title: string;
  reason: string; // 근거 요약
  payload: ApprovalPayload;
  approvedHash: string | null; // 승인 당시 payload 지문
  status: ApprovalStatus;
  createdAt: string;
  decidedAt: string | null;
  executeAfter: string | null; // 이 시각 이후 실행(메일 30초 취소)
  executedAt: string | null;
  result: string | null;
  error: string | null;
  sample?: boolean;
}

export interface Draft {
  id: string;
  to: string;
  subject: string;
  body: string;
  createdAt: string;
  approvalId: string;
}

export interface FileRecord {
  id: string;
  action: "trash" | "restore" | "save";
  collection: string;
  targetId: string;
  targetTitle: string;
  at: string;
}

export interface AuditEntry {
  id: string;
  at: string;
  actor: "사람" | "시스템" | "AI";
  action: string;
  target: string; // 이름·제목만(번호·주소 금지)
  result: string;
}

export interface LlmUsage {
  id: string;
  at: string;
  purpose: string;
  tier: Tier;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  fallback: boolean;
  note: string | null;
}

export type Tier = "FAST" | "MAIN" | "DEEP";

export interface DayBlock {
  code: string;
  name: string;
  start: string; // HH:MM
  end: string;
}

export interface DashboardEntry {
  name: string;
  url: string;
  type: string;
  tags: string[];
  embed: boolean;
  note?: string;
}

export interface Settings {
  id: "settings";
  monthlyBudgetUsd: number;
  /** 화면에서 고친 작업 공간 설정(없으면 config/*.json 기본값) */
  areas?: Area[];
  dayBlocks?: DayBlock[];
  dashboards?: { types: string[]; items: DashboardEntry[] };
  /** 캘린더 ID → 영역. 코드에 캘린더 ID를 쓰지 않고 설정 화면에서 정합니다. */
  calendarMap?: Record<string, { area: AreaCode; include: boolean; name: string }>;
}

/** 외부 연동 상태(6단계). 토큰은 암호화된 문자열로만 저장합니다. */
export interface Integration {
  id: "google";
  connected: boolean;
  account: string | null; // 가린 계정(예: ab***@gmail.com)
  scopes: string[];
  tokenEnc: string | null; // ENCRYPTION_KEY 로 암호화한 토큰 묶음
  lastSyncAt: string | null;
  lastError: string | null;
  lastResult: string | null;
}

/** 예약 작업 실행 기록 */
export interface JobRun {
  id: string; // 작업 이름
  lastRunAt: string | null;
  lastMinuteKey: string | null; // 같은 분에 두 번 실행 방지
  lastStatus: "ok" | "skipped" | "error" | null;
  lastMessage: string | null;
  failStreak: number;
  quietUntil: string | null; // 네트워크 실패 시 조용히 기다릴 시각
}

/** 7단계 업무 지시 */
export type OrderStepName = "intake" | "meeting" | "research" | "work" | "review" | "integrate" | "final" | "report";
export interface OrderStep {
  name: OrderStepName;
  status: "pending" | "running" | "done" | "error";
  by: string; // 담당 구성원 이름
  output: string;
  at: string | null;
}
export interface Order {
  id: string;
  instruction: string;
  title: string;
  area: AreaCode | null;
  revision: number; // 판번호
  status: "received" | "running" | "reported" | "finalized" | "error";
  steps: OrderStep[];
  feedback: string | null; // 수정 요청 내용
  parentId: string | null;
  outputFolder: string | null;
  outputFiles: string[];
  usedFallback: boolean;
  createdAt: string;
  updatedAt: string;
  error: string | null;
}

/** 8단계 지식 노트 */
export interface Note {
  id: string;
  title: string;
  kind: "자료" | "노트" | "결과물";
  area: AreaCode;
  concepts: string[];
  cluster: string | null; // 묶음 id
  aiLocked: boolean; // AI가 고치지 못하게 잠금
  body: string;
  status: "active" | "trashed";
  createdAt: string;
  updatedAt: string;
}

export interface NoteCluster {
  id: string;
  name: string;
  color: string;
  concepts: string[];
  noteIds: string[];
}

export interface Collections {
  tasks: Task;
  events: CalendarEvent;
  messages: Message;
  approvals: Approval;
  drafts: Draft;
  fileRecords: FileRecord;
  audit: AuditEntry;
  llmUsage: LlmUsage;
  settings: Settings;
  integrations: Integration;
  jobs: JobRun;
  orders: Order;
  notes: Note;
  clusters: NoteCluster;
}
export type CollectionName = keyof Collections;

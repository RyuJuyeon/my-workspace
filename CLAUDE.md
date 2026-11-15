# CLAUDE.md — 개인 AI 워크스페이스 프로젝트 규칙

이 파일은 AI 코딩 도우미(Claude Code)가 이 폴더에서 일할 때 **가장 먼저 읽는 규칙**입니다.
사람이 정하고, AI는 반영만 합니다. 바탕은 『개인 AI 워크스페이스 구축 가이드』(하정윤, 2026. 11. 13.)입니다.

## 이 프로젝트는

교사 1인이 쓰는 웹 작업 공간입니다. 수업·담임·업무분장·연수·대외활동·개인 일을 한 화면에 모으고,
AI가 읽기·정리·초안까지 해 두면 **사람은 확인하고 승인만** 합니다. 여러 사람이 함께 쓰는 시스템이 아닙니다.

## 절대 규칙 (협상 대상 아님)

1. **발송·결재·삭제·외부 게시는 승인 상태를 거쳐야만 실행한다.** 승인 없는 실행 경로를 만들지 않는다.
   실행 함수는 `lib/approval/execute.ts`의 `executeApproval(id)` 하나뿐이다.
2. **파일·자료를 영구 삭제하는 코드를 만들지 않는다.** 삭제는 휴지통으로 옮기고(`status: "trashed"`) 기록만 남긴다.
   Store 인터페이스에는 삭제 함수가 없다.
3. **비밀값은 `.env.local`과 호스팅 환경변수에만 둔다.** 코드·로그·문서·커밋·AI 채팅에 남기지 않는다.
4. **모든 AI 호출은 `lib/llm`의 `callLLM` 하나를 통한다.** 다른 곳에서 AI SDK를 import하지 않는다.
5. **모든 저장은 `lib/data`의 창구(`getStore()`) 하나를 통한다.** 화면·API는 파일이나 DB를 직접 건드리지 않는다.
6. **숫자 계산은 코드로, 서술만 AI로 한다.** 지표는 `lib/metrics.ts`의 순수 함수가 계산한다.

추가 규칙
- AI 지시문은 코드에 쓰지 않고 `prompts/*.md`에 둔다. 파일마다 `## system`과 `## user` 절이 반드시 있다.
- 학생·학부모 등 타인의 연락처(전화·메일)는 AI 입력에서 지운다(`lib/privacy.ts`, `callLLM` 안에서 자동).
- 메일·메시지는 본문을 저장하지 않고 200자 요약만 저장한다. 메시지는 7일 뒤 지울 날짜(`purgeAt`)를 둔다.
- NEIS·K-에듀파인 결재, 예산 집행, 생활지도 판단은 C등급: 앱은 알림만, 처리는 원래 시스템에서 사람이.
- 확인하지 못한 사실은 지어내지 말고 `[확인 필요]`로 표시한다.

## 기술 선택 (버전은 package.json에 고정)

| 항목 | 선택 |
|---|---|
| 프레임워크 | Next.js 16 (App Router) + React 19 |
| 언어 | TypeScript strict |
| 스타일 | 전역 CSS 변수(`app/globals.css`) + CSS Modules |
| 테스트 | vitest (`tests/`) |
| AI | `@anthropic-ai/sdk` — `lib/llm` 안에서만 |
| 운영 DB | Supabase — `lib/data/supabase.ts` 안에서만 (10단계에서 켬) |

프레임워크는 버전마다 규칙이 바뀝니다. 작업 전에 **설치된 버전의 공식 문서**
(`node_modules/next/dist/docs/`)를 먼저 읽고 시작한다. 예: Next 16에서 라우트의 `params`는 Promise다.

## 폴더 규칙

| 폴더 | 내용 | 주로 고치는 사람 |
|---|---|---|
| `CLAUDE.md` | 이 규칙 | 사람 |
| `docs/` | 번호 붙인 설계·결정 문서 | AI가 쓰고 사람이 확인 |
| `app/` | 화면과 API | AI |
| `lib/data/` | 저장 창구(데모·로컬·운영) | AI |
| `lib/llm/` | AI 호출 관문 | AI |
| `lib/approval/` | 승인 관문과 실행기 | AI |
| `prompts/` | AI 지시문 마크다운 | 사람이 다듬음 |
| `config/` | 영역·하루 구조·승인 등급·예산(JSON) | 사람 |
| `supabase/schema.sql` | DB 설계도 | AI |
| `scripts/` | 안전 점검·비밀값 생성·이관·배포 보조, `scripts/windows/` 상시 서버 | AI |
| `lib/ingest/` `lib/integrations/` `lib/jobs/` | 6단계 수집·Google·예약 작업 | AI |
| `lib/team/` | 7단계 AI 팀 파이프라인·워드 저장 | AI |
| `lib/notes/` `lib/vault/` | 8단계 지식 노트·두뇌 볼트 | AI |
| `결과물/` `두뇌볼트/` `logs/` | PC에만 있는 결과물 — 저장소·배포 제외 | — |
| `data/` | 실사용 자료(npm start) — 저장소·배포 제외 | — |
| `data-dev/` | 개발용 자료(npm run dev) — 실사용과 섞이지 않게 분리 | — |

## 실행 모드 (환경변수로 자동 선택)

| 모드 | 조건 | 저장 |
|---|---|---|
| 데모 | `DEMO_MODE=1` | 메모리 + 예시 데이터 (끄면 사라짐) |
| 로컬 | 기본값 | `data/store.json` 한 파일 |
| 운영 | `SUPABASE_URL`·`SUPABASE_SERVICE_ROLE_KEY`·`OWNER_ID` 모두 있음 | Supabase |

## 작업 방식 — 지시 → 확인 → 기록

- 계획을 먼저 표로 보여 주고, 사람이 좋다고 하면 시작한다.
- 끝나면 `npm test`, `npm run typecheck`, `npm run audit:safety` 결과를 보여 준다.
  `audit:safety`는 **0건**이어야 한다. 0건이 아니면 고치고 다시 검색한다.
- 결정과 한계는 `docs/`에 새 번호 문서로 남기고 커밋한다.
- 기존 화면을 새로 만들지 말고 고쳐서 붙인다.
- "바로 보내기" 같은 편의 버튼을 만들지 않는다. 실행은 반드시 승인함을 거친다.

## 6~10단계에서 추가된 규칙

- 바깥 자료는 모두 `lib/ingest/pipeline.ts`의 공통 순서(수집→형식→개인정보→분류→회신 판정→저장→알림)를 지난다.
- 예약 작업은 `lib/jobs/index.ts` 한 파일에만 등록한다. 외부 호출은 `/api/cron/[이름]` 하나, `CRON_SECRET` 필수.
- Google 발송·초안·일정 쓰기(`sendGmail` 등)는 `lib/approval/actions.ts`에서만 부른다. `GOOGLE_WRITE_ENABLED=1`일 때만 실제로 쓴다.
- 토큰은 `lib/crypto.ts`로 암호화해서만 저장한다. 설정 화면에는 계정을 가려서 보여 준다.
- AI 팀 구성원은 `config/team.json`의 공통 규칙을 지시문 앞에 받는다. 발송·결재·삭제는 "결정 필요"로만 적는다.
- 파일 저장(결과물·두뇌 볼트·백업)은 `lib/team/output.ts`, `lib/vault`, `lib/data/backup.ts`에서만, PC에서만(`VERCEL`이면 안 함).
- 유목화는 `lib/notes/cluster.ts`의 순수 함수. 같은 입력이면 같은 출력, 이름·색은 안정화로 유지.
- 서버는 `127.0.0.1`에서만 연다. 공개 배포는 `ALLOWED_EMAIL`(로그인)과 `ENCRYPTION_KEY`가 있을 때만(`proxy.ts`).

## 작업 공간 설정
- 영역·하루 시간대·대시보드는 `lib/settings.ts`의 `getAreas()`·`getDayBlocks()`·`getDashboards()`로만 읽는다.
  설정 화면에서 고친 값은 저장 창구(settings)에, `config/*.json`은 기본값으로만 둔다(앱이 config 파일을 고치지 않음).
- 영역 코드는 바꾸지 않고, 자료가 연결된 기존 영역은 빼지 않는다.

## 디자인
- 왼쪽 칠판 레일(`app/Rail.tsx`) + 종이 배경. 토큰은 `app/globals.css`의 CSS 변수만 쓴다.
- 색: 칠판 `--board`, 분필 `--chalk`, 주 동작 `--accent`, 노란 분필 `--yellow`(강조·포커스), 빨간 펜 `--warn`(밀린 일·경고).

## 현재 상태

1~10단계 코드 완료(`docs/12-구축기록.md`). 계정·키 연결은 사람이 할 일 — `docs/13-연동가이드.md`.

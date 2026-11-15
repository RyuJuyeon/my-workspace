// 실행기 — 실제로 무언가를 바꾸는 코드. 이 파일은 execute.ts 만 import 합니다.
// (scripts/audit-safety.mjs 가 다른 곳에서의 import 를 찾아냅니다.)
import { getStore, newId } from "@/lib/data";
import {
  createGmailDraft,
  getIntegration,
  hasScope,
  insertCalendarEvent,
  sendGmail,
  writeEnabled,
} from "@/lib/integrations/google";
import type { Approval, EmailPayload, EventPayload, TrashPayload } from "@/lib/types";

export async function runAction(a: Approval): Promise<string> {
  const store = getStore();
  switch (a.kind) {
    case "send_email": {
      const p = a.payload as EmailPayload;
      // 실제 발송은 ① GOOGLE_WRITE_ENABLED=1 ② Google 연결 ③ 발송 권한, 셋이 모두 있을 때만.
      // 아니면 보내지 않고 정직하게 "모의 실행"으로 기록합니다.
      const integ = await getIntegration();
      const canSend = writeEnabled() && integ?.connected && hasScope(integ, "gmail.send");
      let result: string;
      if (canSend) {
        await sendGmail(p.to, p.subject, p.body);
        result = `Gmail로 발송함 — 제목 "${p.subject}"`;
      } else {
        result = `모의 실행: 메일 쓰기 연동이 꺼져 있어 실제 발송 없이 기록만 남김 — 제목 "${p.subject}"`;
      }
      if (p.sourceMessageId) await store.update("messages", p.sourceMessageId, { status: "done" });
      return result;
    }
    case "save_draft": {
      const p = a.payload as EmailPayload;
      await store.insert("drafts", {
        id: newId("d_"),
        to: p.to,
        subject: p.subject,
        body: p.body,
        createdAt: new Date().toISOString(),
        approvalId: a.id,
      });
      const integ = await getIntegration();
      if (writeEnabled() && integ?.connected && hasScope(integ, "gmail.compose")) {
        await createGmailDraft(p.to, p.subject, p.body);
        return `초안 저장함(앱 + Gmail 임시보관함) — "${p.subject}"`;
      }
      return `초안 저장함 — "${p.subject}"`;
    }
    case "confirm_event": {
      const p = a.payload as EventPayload;
      await store.insert("events", {
        id: newId("e_"),
        area: p.area,
        title: p.title,
        start: p.start,
        end: p.end,
        source: "approval",
        status: "confirmed",
        hiddenUntil: null,
      });
      const integ = await getIntegration();
      if (writeEnabled() && integ?.connected && hasScope(integ, "calendar.events")) {
        await insertCalendarEvent(p.title, p.start, p.end);
        return `일정 확정함(앱 + Google 캘린더) — "${p.title}"`;
      }
      return `일정 확정함 — "${p.title}"`;
    }
    case "move_to_trash": {
      // 영구 삭제 없음: 상태만 '휴지통'으로 바꾸고 이동 기록을 남깁니다.
      const p = a.payload as TrashPayload;
      const updated = await store.update(p.collection, p.targetId, { status: "trashed" } as never);
      if (!updated) throw new Error("대상을 찾지 못함");
      await store.insert("fileRecords", {
        id: newId("f_"),
        action: "trash",
        collection: p.collection,
        targetId: p.targetId,
        targetTitle: p.targetTitle,
        at: new Date().toISOString(),
      });
      return `휴지통으로 옮김 — "${p.targetTitle}" (복원 가능)`;
    }
  }
}

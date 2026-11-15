import { getAreas } from "@/lib/settings";
import NotesClient from "./NotesClient";

export const metadata = { title: "지식 노트 · 나의 AI 워크스페이스" };
export const dynamic = "force-dynamic";

export default async function NotesPage() {
  return <NotesClient areas={await getAreas()} />;
}

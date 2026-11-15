import { groupDashboards } from "@/lib/dashboards";
import { getDashboards } from "@/lib/settings";
import DashboardsClient from "./DashboardsClient";

export const metadata = { title: "대시보드 · 나의 AI 워크스페이스" };
export const dynamic = "force-dynamic";

export default async function DashboardsPage() {
  const d = await getDashboards();
  return <DashboardsClient groups={groupDashboards(d.items, d.types)} />;
}

import { NextResponse } from "next/server";
import { monitor } from "../../../../lib/architecture/monitor";
import { canOpen } from "../../../../lib/architecture/state";
import { getViewer } from "../../../../lib/viewer";

export const dynamic = "force-dynamic";

/** The Control Center's live checks (🟢 Live), for the roles allowed to open it; anyone else: 404. */
export async function GET() {
  if (!(await canOpen())) return new NextResponse("Not found", { status: 404 });
  const viewer = await getViewer();
  const siteId = viewer.memberships[0]?.site.id ?? "";
  return NextResponse.json(await monitor(siteId), { headers: { "Cache-Control": "no-store" } });
}

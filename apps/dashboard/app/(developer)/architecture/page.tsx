import type { Metadata } from "next";
import { Suspense } from "react";
import { ControlCenter } from "../../../components/architecture/control-center";
import { loadState, requireAccess } from "../../../lib/architecture/state";
import { saveAccessAction, syncUpAction } from "./actions";

export const metadata: Metadata = { title: "Architecture Control Center" };

/** The Architecture Control Center (ADR 0025): only the roles chosen by an Owner; everyone else gets "not found". */
export default async function ArchitecturePage() {
  const { owner } = await requireAccess();
  const state = await loadState();
  return (
    <Suspense>
      <ControlCenter
        snapshot={state.snapshot}
        changes={state.changes}
        syncedAt={state.syncedAt}
        stats={state.stats}
        statsAt={state.statsAt}
        accessRoles={state.accessRoles}
        syncing={state.syncing}
        sourceAvailable={state.sourceAvailable}
        owner={owner}
        sync={syncUpAction}
        saveAccess={saveAccessAction}
      />
    </Suspense>
  );
}

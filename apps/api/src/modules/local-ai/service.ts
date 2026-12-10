import { z } from "zod";
import { AppError } from "../../errors";

/**
 * The local AI switcher (ADR 0043): `pnpm ai` on the Mac starts and stops the llama-servers; the API only asks it,
 * with the shared token. Nothing is stored here.
 */

const slot = z.object({
  id: z.enum(["main", "small"]),
  port: z.number().int(),
  model: z.string().nullable(),
  state: z.enum(["off", "stopping", "starting", "ready", "failed"]),
  since: z.number(),
  error: z.string().nullable(),
  external: z.boolean(),
});

const model = z.object({
  id: z.string(),
  name: z.string(),
  file: z.string(),
  sizeGb: z.number(),
  memoryGb: z.number(),
  note: z.string(),
  downloaded: z.boolean(),
  downloading: z.number().nullable(),
  downloadError: z.string().nullable(),
});

const status = z.object({
  slots: z.array(slot),
  models: z.array(model),
  memoryGb: z.number(),
  freeDiskGb: z.number(),
});

export type SwitcherStatus = z.infer<typeof status>;
export type SlotId = "MAIN" | "SMALL";

/** What the GraphQL API returns: the switcher's answer with the schema's enums and dates. */
export const asLocalAi = (s: SwitcherStatus) => ({
  ...s,
  slots: s.slots.map((x) => ({
    ...x,
    id: x.id === "main" ? ("MAIN" as const) : ("SMALL" as const),
    state: x.state.toUpperCase() as "OFF" | "STOPPING" | "STARTING" | "READY" | "FAILED",
    since: new Date(x.since * 1000),
  })),
});

export type LocalAiService = {
  status(): Promise<SwitcherStatus>;
  switchModel(slot: SlotId, model: string | null): Promise<SwitcherStatus>;
  download(model: string): Promise<SwitcherStatus>;
};

const unavailable = () =>
  new AppError(
    "UNAVAILABLE",
    "The local AI switcher isn't running. Start it on the Mac with `pnpm ai` (in the project folder)."
  );

export function createLocalAiService(
  baseUrl: string | undefined,
  token: string | undefined,
  { timeoutMs = 10_000, fetchImpl = fetch }: { timeoutMs?: number; fetchImpl?: typeof fetch } = {}
): LocalAiService {
  async function call(path: string, body?: unknown): Promise<SwitcherStatus> {
    if (!baseUrl || !token) throw unavailable();
    let res: Response;
    try {
      res = await fetchImpl(`${baseUrl.replace(/\/$/, "")}${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw unavailable();
    }
    const json: unknown = await res.json().catch(() => null);
    if (res.status === 401) {
      throw new AppError("UNAVAILABLE", "The switcher refused the API's token: check LOCAL_AI_SWITCH_TOKEN in .env.");
    }
    if (res.status === 400 || res.status === 409) {
      const message = z.object({ error: z.string() }).safeParse(json);
      throw new AppError("VALIDATION_ERROR", message.success ? message.data.error : "The switcher refused that.");
    }
    const parsed = status.safeParse(json);
    if (!res.ok || !parsed.success) throw unavailable();
    return parsed.data;
  }
  return {
    status: () => call("/status"),
    switchModel: (slot, model) => call("/switch", { slot: slot === "MAIN" ? "main" : "small", model }),
    download: (model) => call("/download", { model }),
  };
}

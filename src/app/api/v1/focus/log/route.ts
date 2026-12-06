import { apiRoute, readJson } from "@/lib/api-auth";
import { findSubjectId, logWork, parseObjective } from "@/lib/focus";

/** POST /api/v1/focus/log — { "subject": "droit", "minutes": 20, "description": "Anki", "objective": "ds" | "kholle" | "aucun" } : ajout rapide sans chrono. */
export const POST = apiRoute(async (req, { db, ctx }) => {
  const body = await readJson<{ subject?: string; minutes?: number | string; description?: string; objective?: string }>(req);
  const minutes = Number(String(body.minutes ?? "").replace(/[^0-9]/g, ""));
  const r = await logWork(db, ctx, { subjectId: findSubjectId(ctx, body.subject), minutes, description: body.description ?? null, objective: parseObjective(body.objective) });
  return { ...r, text: `${minutes} minutes ajoutées${body.subject ? ` en ${body.subject}` : ""}.` };
}, { write: true });

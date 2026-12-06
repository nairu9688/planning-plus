"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/data/auth";
import { correctLastFocus, getFocusStatus, hostSession, logWork, setWorkBlocks, startFreeFocus, stopAnyFocus, type FocusObjective } from "@/lib/focus";
import { loadDs, loadKholles } from "@/lib/data/exams";
import { formatDayShort } from "@/lib/format";
import { addDays, parisDateTime, timeKey } from "@/lib/domain/time";
import { pushSessionsNow } from "@/lib/sync/push-one";

function refresh(userId: string) {
  after(() => pushSessionsNow(userId));
  revalidatePath("/", "layout");
}

/** Focus libre : démarre un chrono sur n'importe quelle matière. */
export async function startFreeFocusAction(subjectId: string | null, description?: string | null, sessionId?: string | null, objective?: FocusObjective) {
  const { supabase, ctx, user } = await requireUser();
  const r = await startFreeFocus(supabase, ctx, { subjectId, description, sessionId, objective });
  refresh(user.id);
  return r;
}

export async function stopFocusAction() {
  const { supabase, ctx, user } = await requireUser();
  const r = await stopAnyFocus(supabase, ctx);
  refresh(user.id);
  return r;
}

/** Ajout rapide : minutes déjà faites, sans chrono. */
export async function logWorkAction(subjectId: string | null, minutes: number, description?: string | null, objective?: FocusObjective) {
  const { supabase, ctx, user } = await requireUser();
  const r = await logWork(supabase, ctx, { subjectId, minutes, description, objective });
  refresh(user.id);
  return r;
}

/** « J'ai oublié de l'arrêter » : remplace la durée du dernier chrono de l'élément. */
export async function correctFocusAction(itemId: string, minutes: number) {
  const { supabase, ctx, user } = await requireUser();
  const r = await correctLastFocus(supabase, ctx, itemId, minutes);
  refresh(user.id);
  return r;
}

export async function focusStatusAction() {
  const { supabase, ctx } = await requireUser();
  return getFocusStatus(supabase, ctx);
}

const KIND: Record<string, string> = { etude: "Étude", maison: "Maison", bibliotheque: "Bibliothèque", libre: "Focus libre" };

/** Session à laquelle un Focus libre s'ajouterait maintenant (affichée dans le formulaire). */
export async function focusHostAction(): Promise<{ id: string; label: string } | null> {
  const { supabase, ctx } = await requireUser();
  const id = await hostSession(supabase, ctx, new Date());
  if (!id) return null;
  const { data } = await supabase.from("study_sessions").select("kind, start_at, end_at, status").eq("id", id).single();
  if (!data) return null;
  const label = `${KIND[data.kind] ?? "Session"} ${timeKey(data.start_at).replace(":", "h")}–${timeKey(data.end_at).replace(":", "h")}${data.status === "bilan_fait" ? " (bilan fait)" : ""}`;
  return { id, label };
}

/**
 * Horaires réels d'un élément, en un ou plusieurs créneaux (« 10h26–12h10 » et « 17h21–18h48 ») :
 * il est rangé dans l'étude s'il y tombe majoritairement, sinon dans une session « Focus libre ».
 * Erreurs renvoyées (pas levées : elles seraient masquées en production).
 */
export async function setWorkBlocksAction(itemId: string, date: string, blocks: { start: string; end: string }[]) {
  const { supabase, ctx, user } = await requireUser();
  const hm = /^\d{2}:\d{2}$/;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !blocks.length || blocks.some((b) => !hm.test(b.start) || !hm.test(b.end))) return { ok: false as const, error: "Horaires invalides" };
  const parsed = blocks.map((b) => ({ start: parisDateTime(date, b.start), end: parisDateTime(b.end <= b.start ? addDays(date, 1) : date, b.end) }));
  try {
    const r = await setWorkBlocks(supabase, ctx, itemId, parsed);
    refresh(user.id);
    const { data } = await supabase.from("study_sessions").select("kind, notes, start_at, end_at").eq("id", r.sessionId).single();
    const where = data ? `${data.notes === "Focus libre" ? "session libre" : (KIND[data.kind] ?? "session").toLowerCase()} ${timeKey(data.start_at).replace(":", "h")}–${timeKey(data.end_at).replace(":", "h")}` : "session";
    return { ok: true as const, ...r, where };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : "Erreur" };
  }
}

/** Choix d'objectif du Focus libre pour une matière : prochain DS, prochaine khôlle, devoirs à faire. */
export async function focusObjectivesAction(subjectId: string) {
  const { supabase, ctx } = await requireUser();
  const now = new Date();
  const [ds, kh, { data: hw }] = await Promise.all([
    loadDs(supabase, ctx.userId, { from: now }),
    loadKholles(supabase, ctx.userId, { from: now }),
    supabase.from("homework").select("id, title, due_at").eq("user_id", ctx.userId).eq("subject_id", subjectId).neq("status", "fait").order("due_at", { nullsFirst: false }).limit(8),
  ]);
  const d = ds.find((x) => x.subject_id === subjectId);
  const k = kh.find((x) => x.subject_id === subjectId);
  return {
    ds: d ? `${d.event.title.replace(/^DS - /, "")} · ${formatDayShort(d.event.start_at)}` : null,
    kholle: k ? `${k.event.title} · ${formatDayShort(k.event.start_at)}` : null,
    homework: (hw ?? []).map((h) => ({ id: h.id as string, title: h.title as string, due: h.due_at ? formatDayShort(h.due_at) : null })),
  };
}

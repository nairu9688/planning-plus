import Link from "next/link";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { requireUser } from "@/lib/data/auth";
import { addDays, dateKey, parisDateTime } from "@/lib/domain/time";
import { isHoliday } from "@/lib/domain/holidays";
import { cn, formatDayLong, formatMinutes, formatTime, keyToDate, relativeDay } from "@/lib/format";
import { PageHeader, SubjectDot } from "@/components/ui/misc";
import { QuickAddButton } from "@/components/shell/quick-add";
import { SuggestionActions } from "./session-controls";
import { FillWeekButton } from "@/components/planner/fill-week";
import type { CalendarEvent, SessionItem, StudySession } from "@/lib/types";

const KIND_LABEL: Record<string, string> = { etude: "Étude", maison: "Maison", suggestion: "Suggestion", bibliotheque: "Bibliothèque", sport: "Sport", libre: "Libre" };

export default async function PlannerPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const sp = await searchParams;
  const { supabase, ctx } = await requireUser();
  const today = dateKey(new Date());
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : addDays(today, -1);
  const days = Array.from({ length: 10 }, (_, i) => addDays(from, i));
  const to = days[days.length - 1];

  const [{ data: sessions }, { data: events }] = await Promise.all([
    supabase
      .from("study_sessions")
      .select("*, items:session_items(*)")
      .eq("user_id", ctx.userId)
      .gte("date", from)
      .lte("date", to)
      .neq("status", "ignoree")
      .order("start_at"),
    supabase
      .from("calendar_events")
      .select("id, kind, title, start_at, subject_id")
      .eq("user_id", ctx.userId)
      .in("kind", ["ds", "kholle"])
      .gte("start_at", parisDateTime(from).toISOString())
      .lt("start_at", parisDateTime(addDays(to, 1)).toISOString()),
  ]);
  const list = (sessions ?? []) as (StudySession & { items: SessionItem[] })[];

  // Temps réellement fait par élément : durée du bilan / Focus libre, sinon chronos (en cours compris).
  const itemIds = list.flatMap((s) => s.items.map((i) => i.id));
  const { data: logs } = itemIds.length
    ? await supabase.from("focus_logs").select("session_item_id, started_at, ended_at").in("session_item_id", itemIds)
    : { data: [] };
  const nowMs = Date.now();
  const logged = new Map<string, number>();
  for (const l of logs ?? []) {
    const m = ((l.ended_at ? Date.parse(l.ended_at) : nowMs) - Date.parse(l.started_at)) / 60_000;
    logged.set(l.session_item_id, (logged.get(l.session_item_id) ?? 0) + Math.max(0, m));
  }
  const realOf = (i: SessionItem) => Math.round(i.actual_minutes ?? logged.get(i.id) ?? 0);

  return (
    <div>
      <PageHeader
        title="Study Planner"
        subtitle="Planifie tes sessions, remplis-les, fais le bilan."
        action={
          <div className="flex flex-wrap gap-2">
            <Link href={`/planner?from=${addDays(from, -7)}`} className="btn btn-outline w-9 p-0" aria-label="Plus tôt"><ChevronLeft className="size-4" /></Link>
            <Link href="/planner" className="btn btn-ghost">Aujourd&apos;hui</Link>
            <Link href={`/planner?from=${addDays(from, 7)}`} className="btn btn-outline w-9 p-0" aria-label="Plus tard"><ChevronRight className="size-4" /></Link>
            <FillWeekButton className="btn-outline" />
            <QuickAddButton className="btn btn-primary" detail={{ type: "session" }}>
              <Plus className="size-4" /> Session
            </QuickAddButton>
          </div>
        }
      />
      <div className="space-y-3">
        {days.map((d) => {
          const daySessions = list.filter((s) => s.date === d);
          const dayEvents = ((events ?? []) as CalendarEvent[]).filter((e) => dateKey(e.start_at) === d);
          const dayReal = daySessions.reduce((a, s) => a + s.items.filter((i) => !i.removed_in_review).reduce((b, i) => b + realOf(i), 0), 0);
          return (
            <section key={d} className={cn("card card-pad", d === today && "ring-1 ring-primary/40", d < today && "opacity-80")}>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex flex-wrap items-center gap-2">
                <h2 className="section-title">
                  {formatDayLong(keyToDate(d))} <span className="text-muted font-normal">· {relativeDay(d, today)}</span>
                  {isHoliday(d, ctx.holidays) && <span className="chip ml-2">vacances</span>}
                </h2>
                {dayReal > 0 && (
                  <span className="rounded-full bg-success/15 text-success px-2.5 py-0.5 text-sm font-semibold tabular-nums" title="Travail fait dans la journée">
                    {formatMinutes(dayReal)}
                  </span>
                )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {dayEvents.map((e) => (
                    <span key={e.id} className="chip font-semibold">
                      <SubjectDot color={ctx.subjectById.get(e.subject_id ?? "")?.color} />
                      {e.kind === "ds" ? "DS" : "Khôlle"} · {formatTime(e.start_at)}
                    </span>
                  ))}
                  <QuickAddButton className="chip h-6 hover:bg-primary-tint" detail={{ type: "session", date: d }}>
                    <Plus className="size-3" /> session
                  </QuickAddButton>
                </div>
              </div>
              {daySessions.length ? (
                <ul className="space-y-2">
                  {daySessions.map((s) => {
                    const items = s.items.filter((i) => !i.removed_in_review);
                    const planned = items.reduce((a, i) => a + i.planned_minutes, 0);
                    const real = items.reduce((a, i) => a + realOf(i), 0);
                    const past = s.status === "bilan_fait" || Date.parse(s.end_at) < nowMs;
                    const suggestion = s.status === "suggeree";
                    return (
                      <li key={s.id} className={cn("rounded-xl p-3 border", suggestion ? "border-dashed border-primary/50" : "border-border hatch")}>
                        <div className="flex flex-wrap items-center gap-2">
                          <Link href={`/planner/${s.id}`} className="flex-1 min-w-0">
                            <div className="flex items-baseline gap-2 flex-wrap">
                              {!suggestion && (real > 0 || past) && (
                                <span className={cn("text-lg font-semibold tabular-nums", real > 0 ? "text-success" : "text-muted")}>{formatMinutes(real)}</span>
                              )}
                              <span className="text-sm font-medium">
                                {KIND_LABEL[s.kind]} · {formatTime(s.start_at)} – {formatTime(s.end_at)}
                              </span>
                              {s.status === "bilan_fait" && <span className="text-[11px] text-success">✓ bilan</span>}
                              {suggestion && <span className="chip">suggérée</span>}
                              {planned > 0 && <span className="text-[11px] text-muted">prévu {formatMinutes(planned)}</span>}
                            </div>
                            {items.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1.5">
                                {items.map((i) => {
                                  const r = realOf(i);
                                  return (
                                    <span key={i.id} className="chip bg-surface">
                                      <SubjectDot color={ctx.subjectById.get(i.subject_id ?? "")?.color} />
                                      {i.description ?? ctx.subjectById.get(i.subject_id ?? "")?.name ?? "Élément"}
                                      {r > 0 && <span className="text-muted tabular-nums">· {formatMinutes(r)}</span>}
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                          </Link>
                          {suggestion ? (
                            <SuggestionActions id={s.id} />
                          ) : (
                            <div className="flex gap-1.5">
                              <Link href={`/planner/${s.id}/focus`} className="btn btn-outline h-8">Focus</Link>
                              <Link href={`/planner/${s.id}/bilan`} className="btn btn-outline h-8">Bilan</Link>
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-muted">Aucune session.</p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

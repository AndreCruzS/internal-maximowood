import { isApproved } from "@/lib/timeOff";
import { selectCompat } from "@/server/compat";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { CALENDAR_COUNTRY, HOLIDAY_COLUMNS, calendarFor, holidaysFor, visibleCalendars, type HolidayCalendar, type OfficeHoliday } from "@/lib/holidays";
import type { HolidayScope } from "@/server/calendar";

export type HolidayPerson = { id: string; full_name: string; photo_url: string | null; company_id: string | null; country: "US" | "BR" | null; departments: string[] };
export type HolidayAbsence = { id: string; person_id: string; starts_on: string; ends_on: string; kind: string; note: string; covered_by: string[] };
export type HolidaysData = {
  ready: boolean;
  holidays: OfficeHoliday[];
  defaultCalendar: HolidayCalendar;
  /** The calendars this viewer can open: all for the Brazil team and HR, only their own for the US team. */
  calendars: HolidayCalendar[];
  month: string; // YYYY-MM
  absences: HolidayAbsence[];
  people: HolidayPerson[];
  canEdit: boolean;
  myPersonId: string | null;
};

const monthBounds = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, "0")}` };
};

/** Office holidays (all calendars), the month's absences with who's out, and the people filters need. */
export async function loadHolidays(supabase: SupabaseClient, user: User, month: string): Promise<HolidaysData> {
  const { from, to } = monthBounds(month);
  const [holidays, absences, people, editor] = await Promise.all([
    supabase.from("office_holidays").select(HOLIDAY_COLUMNS).order("day"),
    selectCompat(
      cols => supabase.from("absences").select(cols).lte("starts_on", to).gte("ends_on", from).order("starts_on"),
      "id, person_id, starts_on, ends_on, kind, note, covered_by, status",
      "id, person_id, starts_on, ends_on, kind, note, covered_by",
    ),
    selectCompat(
      cols => supabase.from("people").select(cols).eq("active", true).order("full_name"),
      "id, full_name, photo_url, company_id, office, live_country, holiday_calendar, work_country, user_id, positions(department_id)",
      "id, full_name, photo_url, company_id, office, live_country, holiday_calendar, user_id, positions(department_id)",
    ),
    supabase.rpc("is_hr_editor"),
  ]);
  type Row = { id: string; full_name: string; photo_url: string | null; company_id: string | null; office: string | null; live_country: string | null; holiday_calendar?: string | null; work_country?: string | null; user_id: string | null; positions: { department_id: string | null }[] };
  const rows = (people.data as Row[] | null) ?? [];
  const me = rows.find(p => p.user_id === user.id) ?? null;
  const canEdit = editor.data === true;
  const defaultCalendar = calendarFor(me?.office, me?.live_country, me?.holiday_calendar, me?.work_country);
  const calendars = visibleCalendars(defaultCalendar, { brazilTeam: me?.work_country === "BR", hrEditor: canEdit });
  // Curitiba's schedule includes Brazil's national holidays.
  const rowsFor = new Set<string>(calendars.includes("curitiba") ? [...calendars, "br"] : calendars);
  const country = (p: Row) => (p.live_country === "BR" || p.live_country === "US" ? p.live_country : p.office === "curitiba" ? "BR" : p.office ? "US" : null);
  return {
    ready: !holidays.error,
    holidays: ((holidays.data as OfficeHoliday[] | null) ?? []).filter(h => rowsFor.has(h.calendar)),
    defaultCalendar,
    calendars,
    month,
    absences: ((absences.data as (HolidayAbsence & { status?: string })[] | null) ?? []).filter(isApproved),
    people: rows.map(p => ({
      id: p.id, full_name: p.full_name, photo_url: p.photo_url, company_id: p.company_id, country: country(p),
      departments: [...new Set(p.positions.map(x => x.department_id).filter(Boolean) as string[])],
    })),
    canEdit,
    myPersonId: me?.id ?? null,
  };
}

/**
 * The holidays a viewer sees on the Calendar and home page. The Brazil team and HR see every
 * country's public holidays (as before). The US team sees only their own company calendar —
 * GMX office or Lumber Plus store, from HR's W2 list (0039) or their office — not Google's US or
 * Brazil feeds, so only the days they're actually off show up.
 */
export async function holidayScopeFor(supabase: SupabaseClient, user: User): Promise<HolidayScope> {
  const [mine, editor] = await Promise.all([
    selectCompat(
      cols => supabase.from("people").select(cols).eq("user_id", user.id).limit(1).maybeSingle(),
      "office, live_country, holiday_calendar, work_country",
      "office, live_country, holiday_calendar",
    ),
    supabase.rpc("is_hr_editor"),
  ]);
  const me = mine.data as { office: string | null; live_country: string | null; holiday_calendar?: string | null; work_country?: string | null } | null;
  if (!me || me.work_country === "BR" || editor.data === true) return { feeds: ["us", "br"] };
  const cal = calendarFor(me.office, me.live_country, me.holiday_calendar, me.work_country);
  if (CALENDAR_COUNTRY[cal] === "BR") return { feeds: ["br"] };
  const { data, error } = await supabase.from("office_holidays").select(HOLIDAY_COLUMNS).in("calendar", [cal]);
  // Holidays table unreadable → fall back to the national US feed rather than show nothing.
  if (error) return { feeds: ["us"] };
  return { feeds: [], office: { source: "us", rows: holidaysFor(cal, (data as OfficeHoliday[] | null) ?? []) } };
}

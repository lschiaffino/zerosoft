// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_calendar_activity_7d9b4d from "@/app/api/calendar/activity/route";
import * as r_calendar_analytics_export_6dea2d from "@/app/api/calendar/analytics/export/route";
import * as r_calendar_blocked_slots_5a7049 from "@/app/api/calendar/blocked-slots/route";
import * as r_calendar_blocked_slots_id_abdb47 from "@/lib/routes/calendar/blocked-slots/[id]/route";
import * as r_calendar_bookings_02a1ee from "@/app/api/calendar/bookings/route";
import * as r_calendar_bookings_id_9b5ed5 from "@/lib/routes/calendar/bookings/[id]/route";
import * as r_calendar_bookings_id_approval_5fdabe from "@/lib/routes/calendar/bookings/[id]/approval/route";
import * as r_calendar_bookings_id_reschedule_4e3147 from "@/lib/routes/calendar/bookings/[id]/reschedule/route";
import * as r_calendar_bookings_id_slots_cea6f8 from "@/lib/routes/calendar/bookings/[id]/slots/route";
import * as r_calendar_bookings_export_b1158d from "@/app/api/calendar/bookings/export/route";
import * as r_calendar_bookings_schedule_2f3efa from "@/app/api/calendar/bookings/schedule/route";
import * as r_calendar_calendars_859b97 from "@/app/api/calendar/calendars/route";
import * as r_calendar_config_22fe66 from "@/app/api/calendar/config/route";
import * as r_calendar_event_types_78224c from "@/app/api/calendar/event-types/route";
import * as r_calendar_event_types_id_47e9ff from "@/lib/routes/calendar/event-types/[id]/route";
import * as r_calendar_event_types_id_availability_e6b2f7 from "@/lib/routes/calendar/event-types/[id]/availability/route";
import * as r_calendar_event_types_id_duplicate_64f4b3 from "@/lib/routes/calendar/event-types/[id]/duplicate/route";
import * as r_calendar_event_types_id_slots_fe642b from "@/lib/routes/calendar/event-types/[id]/slots/route";
import * as r_calendar_event_types_id_workflows_a03445 from "@/lib/routes/calendar/event-types/[id]/workflows/route";
import * as r_calendar_icloud_6e4077 from "@/app/api/calendar/icloud/route";
import * as r_calendar_outlook_disconnect_aeeed3 from "@/app/api/calendar/outlook/disconnect/route";
import * as r_calendar_payments_63aed7 from "@/app/api/calendar/payments/route";
import * as r_calendar_polls_b17e5d from "@/app/api/calendar/polls/route";
import * as r_calendar_polls_id_7d5106 from "@/lib/routes/calendar/polls/[id]/route";
import * as r_calendar_polls_id_book_07fe7a from "@/lib/routes/calendar/polls/[id]/book/route";
import * as r_calendar_privacy_386eb2 from "@/app/api/calendar/privacy/route";
import * as r_calendar_routing_b7cbf8 from "@/app/api/calendar/routing/route";
import * as r_calendar_routing_id_9f319f from "@/lib/routes/calendar/routing/[id]/route";
import * as r_calendar_routing_id_fields_ce9dba from "@/lib/routes/calendar/routing/[id]/fields/route";
import * as r_calendar_routing_id_fields_fieldId_abbef1 from "@/lib/routes/calendar/routing/[id]/fields/[fieldId]/route";
import * as r_calendar_routing_id_rules_5c09f3 from "@/lib/routes/calendar/routing/[id]/rules/route";
import * as r_calendar_routing_id_rules_ruleId_06a3da from "@/lib/routes/calendar/routing/[id]/rules/[ruleId]/route";
import * as r_calendar_routing_id_submissions_ac2963 from "@/lib/routes/calendar/routing/[id]/submissions/route";
import * as r_calendar_schedules_478df2 from "@/app/api/calendar/schedules/route";
import * as r_calendar_schedules_id_6a2723 from "@/lib/routes/calendar/schedules/[id]/route";
import * as r_calendar_sms_2c7484 from "@/app/api/calendar/sms/route";
import * as r_calendar_zoom_1f92a5 from "@/app/api/calendar/zoom/route";

export const routes: Record<string, unknown> = {
  "/api/calendar/activity": r_calendar_activity_7d9b4d,
  "/api/calendar/analytics/export": r_calendar_analytics_export_6dea2d,
  "/api/calendar/blocked-slots": r_calendar_blocked_slots_5a7049,
  "/api/calendar/blocked-slots/[id]": r_calendar_blocked_slots_id_abdb47,
  "/api/calendar/bookings": r_calendar_bookings_02a1ee,
  "/api/calendar/bookings/[id]": r_calendar_bookings_id_9b5ed5,
  "/api/calendar/bookings/[id]/approval": r_calendar_bookings_id_approval_5fdabe,
  "/api/calendar/bookings/[id]/reschedule": r_calendar_bookings_id_reschedule_4e3147,
  "/api/calendar/bookings/[id]/slots": r_calendar_bookings_id_slots_cea6f8,
  "/api/calendar/bookings/export": r_calendar_bookings_export_b1158d,
  "/api/calendar/bookings/schedule": r_calendar_bookings_schedule_2f3efa,
  "/api/calendar/calendars": r_calendar_calendars_859b97,
  "/api/calendar/config": r_calendar_config_22fe66,
  "/api/calendar/event-types": r_calendar_event_types_78224c,
  "/api/calendar/event-types/[id]": r_calendar_event_types_id_47e9ff,
  "/api/calendar/event-types/[id]/availability": r_calendar_event_types_id_availability_e6b2f7,
  "/api/calendar/event-types/[id]/duplicate": r_calendar_event_types_id_duplicate_64f4b3,
  "/api/calendar/event-types/[id]/slots": r_calendar_event_types_id_slots_fe642b,
  "/api/calendar/event-types/[id]/workflows": r_calendar_event_types_id_workflows_a03445,
  "/api/calendar/icloud": r_calendar_icloud_6e4077,
  "/api/calendar/outlook/disconnect": r_calendar_outlook_disconnect_aeeed3,
  "/api/calendar/payments": r_calendar_payments_63aed7,
  "/api/calendar/polls": r_calendar_polls_b17e5d,
  "/api/calendar/polls/[id]": r_calendar_polls_id_7d5106,
  "/api/calendar/polls/[id]/book": r_calendar_polls_id_book_07fe7a,
  "/api/calendar/privacy": r_calendar_privacy_386eb2,
  "/api/calendar/routing": r_calendar_routing_b7cbf8,
  "/api/calendar/routing/[id]": r_calendar_routing_id_9f319f,
  "/api/calendar/routing/[id]/fields": r_calendar_routing_id_fields_ce9dba,
  "/api/calendar/routing/[id]/fields/[fieldId]": r_calendar_routing_id_fields_fieldId_abbef1,
  "/api/calendar/routing/[id]/rules": r_calendar_routing_id_rules_5c09f3,
  "/api/calendar/routing/[id]/rules/[ruleId]": r_calendar_routing_id_rules_ruleId_06a3da,
  "/api/calendar/routing/[id]/submissions": r_calendar_routing_id_submissions_ac2963,
  "/api/calendar/schedules": r_calendar_schedules_478df2,
  "/api/calendar/schedules/[id]": r_calendar_schedules_id_6a2723,
  "/api/calendar/sms": r_calendar_sms_2c7484,
  "/api/calendar/zoom": r_calendar_zoom_1f92a5,
};

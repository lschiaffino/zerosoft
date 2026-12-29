// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_people_audit_93dd81 from "@/app/api/people/audit/route";
import * as r_people_calendar_b80a38 from "@/app/api/people/calendar/route";
import * as r_people_changes_bfd202 from "@/app/api/people/changes/route";
import * as r_people_changes_id_55051b from "@/lib/routes/people/changes/[id]/route";
import * as r_people_checklists_1640d6 from "@/app/api/people/checklists/route";
import * as r_people_checklists_id_6f9e2b from "@/lib/routes/people/checklists/[id]/route";
import * as r_people_checklists_id_remind_b18680 from "@/lib/routes/people/checklists/[id]/remind/route";
import * as r_people_custom_reports_0c4f56 from "@/app/api/people/custom-reports/route";
import * as r_people_custom_reports_id_2c6b0e from "@/lib/routes/people/custom-reports/[id]/route";
import * as r_people_cycles_0fc031 from "@/app/api/people/cycles/route";
import * as r_people_cycles_id_efa1c3 from "@/lib/routes/people/cycles/[id]/route";
import * as r_people_cycles_id_launch_0b6bbf from "@/lib/routes/people/cycles/[id]/launch/route";
import * as r_people_cycles_id_peers_f99e91 from "@/lib/routes/people/cycles/[id]/peers/route";
import * as r_people_cycles_id_remind_d918ba from "@/lib/routes/people/cycles/[id]/remind/route";
import * as r_people_documents_c4a5a0 from "@/app/api/people/documents/route";
import * as r_people_documents_id_b87e80 from "@/lib/routes/people/documents/[id]/route";
import * as r_people_documents_id_ack_6a328b from "@/lib/routes/people/documents/[id]/ack/route";
import * as r_people_employees_bfcecf from "@/app/api/people/employees/route";
import * as r_people_employees_id_50e483 from "@/lib/routes/people/employees/[id]/route";
import * as r_people_employees_id_balances_875d08 from "@/lib/routes/people/employees/[id]/balances/route";
import * as r_people_employees_id_compensation_d329f0 from "@/lib/routes/people/employees/[id]/compensation/route";
import * as r_people_employees_id_exit_50b33a from "@/lib/routes/people/employees/[id]/exit/route";
import * as r_people_employees_id_exit_interview_02f27a from "@/lib/routes/people/employees/[id]/exit-interview/route";
import * as r_people_employees_id_goals_ebbe68 from "@/lib/routes/people/employees/[id]/goals/route";
import * as r_people_employees_id_history_9613f9 from "@/lib/routes/people/employees/[id]/history/route";
import * as r_people_employees_id_notes_ad26b3 from "@/lib/routes/people/employees/[id]/notes/route";
import * as r_people_employees_id_offboard_04ae7b from "@/lib/routes/people/employees/[id]/offboard/route";
import * as r_people_employees_id_one_on_ones_bb6125 from "@/lib/routes/people/employees/[id]/one-on-ones/route";
import * as r_people_employees_id_photo_c28631 from "@/lib/routes/people/employees/[id]/photo/route";
import * as r_people_employees_id_scheduled_862cfd from "@/lib/routes/people/employees/[id]/scheduled/route";
import * as r_people_employees_id_trainings_987200 from "@/lib/routes/people/employees/[id]/trainings/route";
import * as r_people_export_300a5f from "@/app/api/people/export/route";
import * as r_people_fields_9f033f from "@/app/api/people/fields/route";
import * as r_people_fields_id_aac852 from "@/lib/routes/people/fields/[id]/route";
import * as r_people_goals_id_8fdba3 from "@/lib/routes/people/goals/[id]/route";
import * as r_people_handbook_135459 from "@/app/api/people/handbook/route";
import * as r_people_holidays_8ea089 from "@/app/api/people/holidays/route";
import * as r_people_holidays_id_721e4d from "@/lib/routes/people/holidays/[id]/route";
import * as r_people_import_a04362 from "@/app/api/people/import/route";
import * as r_people_me_e08b12 from "@/app/api/people/me/route";
import * as r_people_notes_id_6b23a5 from "@/lib/routes/people/notes/[id]/route";
import * as r_people_one_on_ones_id_15a85c from "@/lib/routes/people/one-on-ones/[id]/route";
import * as r_people_org_da6258 from "@/app/api/people/org/route";
import * as r_people_policies_f4012e from "@/app/api/people/policies/route";
import * as r_people_policies_id_e2a5eb from "@/lib/routes/people/policies/[id]/route";
import * as r_people_reports_301486 from "@/app/api/people/reports/route";
import * as r_people_reviews_98b89d from "@/app/api/people/reviews/route";
import * as r_people_reviews_id_787d24 from "@/lib/routes/people/reviews/[id]/route";
import * as r_people_scheduled_id_991a24 from "@/lib/routes/people/scheduled/[id]/route";
import * as r_people_settings_1c101c from "@/app/api/people/settings/route";
import * as r_people_surveys_8061a4 from "@/app/api/people/surveys/route";
import * as r_people_surveys_id_3c0e75 from "@/lib/routes/people/surveys/[id]/route";
import * as r_people_tasks_id_2b774f from "@/lib/routes/people/tasks/[id]/route";
import * as r_people_templates_58377e from "@/app/api/people/templates/route";
import * as r_people_templates_id_76fca8 from "@/lib/routes/people/templates/[id]/route";
import * as r_people_time_off_c7c1a1 from "@/app/api/people/time-off/route";
import * as r_people_time_off_id_18b1c6 from "@/lib/routes/people/time-off/[id]/route";
import * as r_people_training_records_id_c439f5 from "@/lib/routes/people/training-records/[id]/route";
import * as r_people_trainings_689f55 from "@/app/api/people/trainings/route";
import * as r_people_trainings_id_6c189e from "@/lib/routes/people/trainings/[id]/route";

export const routes: Record<string, unknown> = {
  "/api/people/audit": r_people_audit_93dd81,
  "/api/people/calendar": r_people_calendar_b80a38,
  "/api/people/changes": r_people_changes_bfd202,
  "/api/people/changes/[id]": r_people_changes_id_55051b,
  "/api/people/checklists": r_people_checklists_1640d6,
  "/api/people/checklists/[id]": r_people_checklists_id_6f9e2b,
  "/api/people/checklists/[id]/remind": r_people_checklists_id_remind_b18680,
  "/api/people/custom-reports": r_people_custom_reports_0c4f56,
  "/api/people/custom-reports/[id]": r_people_custom_reports_id_2c6b0e,
  "/api/people/cycles": r_people_cycles_0fc031,
  "/api/people/cycles/[id]": r_people_cycles_id_efa1c3,
  "/api/people/cycles/[id]/launch": r_people_cycles_id_launch_0b6bbf,
  "/api/people/cycles/[id]/peers": r_people_cycles_id_peers_f99e91,
  "/api/people/cycles/[id]/remind": r_people_cycles_id_remind_d918ba,
  "/api/people/documents": r_people_documents_c4a5a0,
  "/api/people/documents/[id]": r_people_documents_id_b87e80,
  "/api/people/documents/[id]/ack": r_people_documents_id_ack_6a328b,
  "/api/people/employees": r_people_employees_bfcecf,
  "/api/people/employees/[id]": r_people_employees_id_50e483,
  "/api/people/employees/[id]/balances": r_people_employees_id_balances_875d08,
  "/api/people/employees/[id]/compensation": r_people_employees_id_compensation_d329f0,
  "/api/people/employees/[id]/exit": r_people_employees_id_exit_50b33a,
  "/api/people/employees/[id]/exit-interview": r_people_employees_id_exit_interview_02f27a,
  "/api/people/employees/[id]/goals": r_people_employees_id_goals_ebbe68,
  "/api/people/employees/[id]/history": r_people_employees_id_history_9613f9,
  "/api/people/employees/[id]/notes": r_people_employees_id_notes_ad26b3,
  "/api/people/employees/[id]/offboard": r_people_employees_id_offboard_04ae7b,
  "/api/people/employees/[id]/one-on-ones": r_people_employees_id_one_on_ones_bb6125,
  "/api/people/employees/[id]/photo": r_people_employees_id_photo_c28631,
  "/api/people/employees/[id]/scheduled": r_people_employees_id_scheduled_862cfd,
  "/api/people/employees/[id]/trainings": r_people_employees_id_trainings_987200,
  "/api/people/export": r_people_export_300a5f,
  "/api/people/fields": r_people_fields_9f033f,
  "/api/people/fields/[id]": r_people_fields_id_aac852,
  "/api/people/goals/[id]": r_people_goals_id_8fdba3,
  "/api/people/handbook": r_people_handbook_135459,
  "/api/people/holidays": r_people_holidays_8ea089,
  "/api/people/holidays/[id]": r_people_holidays_id_721e4d,
  "/api/people/import": r_people_import_a04362,
  "/api/people/me": r_people_me_e08b12,
  "/api/people/notes/[id]": r_people_notes_id_6b23a5,
  "/api/people/one-on-ones/[id]": r_people_one_on_ones_id_15a85c,
  "/api/people/org": r_people_org_da6258,
  "/api/people/policies": r_people_policies_f4012e,
  "/api/people/policies/[id]": r_people_policies_id_e2a5eb,
  "/api/people/reports": r_people_reports_301486,
  "/api/people/reviews": r_people_reviews_98b89d,
  "/api/people/reviews/[id]": r_people_reviews_id_787d24,
  "/api/people/scheduled/[id]": r_people_scheduled_id_991a24,
  "/api/people/settings": r_people_settings_1c101c,
  "/api/people/surveys": r_people_surveys_8061a4,
  "/api/people/surveys/[id]": r_people_surveys_id_3c0e75,
  "/api/people/tasks/[id]": r_people_tasks_id_2b774f,
  "/api/people/templates": r_people_templates_58377e,
  "/api/people/templates/[id]": r_people_templates_id_76fca8,
  "/api/people/time-off": r_people_time_off_c7c1a1,
  "/api/people/time-off/[id]": r_people_time_off_id_18b1c6,
  "/api/people/training-records/[id]": r_people_training_records_id_c439f5,
  "/api/people/trainings": r_people_trainings_689f55,
  "/api/people/trainings/[id]": r_people_trainings_id_6c189e,
};

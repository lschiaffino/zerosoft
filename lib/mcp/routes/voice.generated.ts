// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_voice_ask_cca7c3 from "@/app/api/voice/ask/route";
import * as r_voice_bookings_c7d927 from "@/app/api/voice/bookings/route";
import * as r_voice_brief_adca00 from "@/app/api/voice/brief/route";
import * as r_voice_command_378463 from "@/app/api/voice/command/route";
import * as r_voice_dictate_bb844a from "@/app/api/voice/dictate/route";
import * as r_voice_dictionary_cd1ace from "@/app/api/voice/dictionary/route";
import * as r_voice_dictionary_id_c40d82 from "@/lib/routes/voice/dictionary/[id]/route";
import * as r_voice_folders_21ffe9 from "@/app/api/voice/folders/route";
import * as r_voice_folders_id_deb63f from "@/lib/routes/voice/folders/[id]/route";
import * as r_voice_prompts_5c1a16 from "@/app/api/voice/prompts/route";
import * as r_voice_prompts_id_34d832 from "@/lib/routes/voice/prompts/[id]/route";
import * as r_voice_send_targets_e585cb from "@/app/api/voice/send-targets/route";
import * as r_voice_sessions_98f18d from "@/app/api/voice/sessions/route";
import * as r_voice_sessions_id_3be218 from "@/lib/routes/voice/sessions/[id]/route";
import * as r_voice_sessions_id_assist_fde25c from "@/app/api/voice/sessions/[id]/assist/route";
import * as r_voice_sessions_id_chat_f0ab66 from "@/app/api/voice/sessions/[id]/chat/route";
import * as r_voice_sessions_id_chunks_2ba8bb from "@/app/api/voice/sessions/[id]/chunks/route";
import * as r_voice_sessions_id_close_ad1340 from "@/lib/routes/voice/sessions/[id]/close/route";
import * as r_voice_sessions_id_enhance_254979 from "@/app/api/voice/sessions/[id]/enhance/route";
import * as r_voice_sessions_id_file_10f0c7 from "@/app/api/voice/sessions/[id]/file/route";
import * as r_voice_sessions_id_heartbeat_8e3869 from "@/lib/routes/voice/sessions/[id]/heartbeat/route";
import * as r_voice_sessions_id_link_a2aaf9 from "@/lib/routes/voice/sessions/[id]/link/route";
import * as r_voice_sessions_id_send_397102 from "@/lib/routes/voice/sessions/[id]/send/route";
import * as r_voice_sessions_id_share_65c0a1 from "@/lib/routes/voice/sessions/[id]/share/route";
import * as r_voice_settings_b454e0 from "@/app/api/voice/settings/route";
import * as r_voice_shared_48b0dd from "@/app/api/voice/shared/route";
import * as r_voice_templates_4f9a0d from "@/app/api/voice/templates/route";
import * as r_voice_templates_id_de0403 from "@/lib/routes/voice/templates/[id]/route";
import * as r_voice_usage_c3ec9e from "@/app/api/voice/usage/route";
import * as r_voice_workspace_ae0d38 from "@/app/api/voice/workspace/route";

export const routes: Record<string, unknown> = {
  "/api/voice/ask": r_voice_ask_cca7c3,
  "/api/voice/bookings": r_voice_bookings_c7d927,
  "/api/voice/brief": r_voice_brief_adca00,
  "/api/voice/command": r_voice_command_378463,
  "/api/voice/dictate": r_voice_dictate_bb844a,
  "/api/voice/dictionary": r_voice_dictionary_cd1ace,
  "/api/voice/dictionary/[id]": r_voice_dictionary_id_c40d82,
  "/api/voice/folders": r_voice_folders_21ffe9,
  "/api/voice/folders/[id]": r_voice_folders_id_deb63f,
  "/api/voice/prompts": r_voice_prompts_5c1a16,
  "/api/voice/prompts/[id]": r_voice_prompts_id_34d832,
  "/api/voice/send-targets": r_voice_send_targets_e585cb,
  "/api/voice/sessions": r_voice_sessions_98f18d,
  "/api/voice/sessions/[id]": r_voice_sessions_id_3be218,
  "/api/voice/sessions/[id]/assist": r_voice_sessions_id_assist_fde25c,
  "/api/voice/sessions/[id]/chat": r_voice_sessions_id_chat_f0ab66,
  "/api/voice/sessions/[id]/chunks": r_voice_sessions_id_chunks_2ba8bb,
  "/api/voice/sessions/[id]/close": r_voice_sessions_id_close_ad1340,
  "/api/voice/sessions/[id]/enhance": r_voice_sessions_id_enhance_254979,
  "/api/voice/sessions/[id]/file": r_voice_sessions_id_file_10f0c7,
  "/api/voice/sessions/[id]/heartbeat": r_voice_sessions_id_heartbeat_8e3869,
  "/api/voice/sessions/[id]/link": r_voice_sessions_id_link_a2aaf9,
  "/api/voice/sessions/[id]/send": r_voice_sessions_id_send_397102,
  "/api/voice/sessions/[id]/share": r_voice_sessions_id_share_65c0a1,
  "/api/voice/settings": r_voice_settings_b454e0,
  "/api/voice/shared": r_voice_shared_48b0dd,
  "/api/voice/templates": r_voice_templates_4f9a0d,
  "/api/voice/templates/[id]": r_voice_templates_id_de0403,
  "/api/voice/usage": r_voice_usage_c3ec9e,
  "/api/voice/workspace": r_voice_workspace_ae0d38,
};

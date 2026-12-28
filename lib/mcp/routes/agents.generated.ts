// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_agents_1cb913 from "@/app/api/agents/route";
import * as r_agents_id_7845c4 from "@/app/api/agents/[id]/route";
import * as r_agents_id_ab_e53462 from "@/lib/routes/agents/[id]/ab/route";
import * as r_agents_id_access_8dfd2c from "@/lib/routes/agents/[id]/access/route";
import * as r_agents_id_analytics_40808b from "@/lib/routes/agents/[id]/analytics/route";
import * as r_agents_id_approvals_665539 from "@/lib/routes/agents/[id]/approvals/route";
import * as r_agents_id_approvals_aid_7c3157 from "@/lib/routes/agents/[id]/approvals/[aid]/route";
import * as r_agents_id_blocked_b14162 from "@/lib/routes/agents/[id]/blocked/route";
import * as r_agents_id_channels_cdad02 from "@/lib/routes/agents/[id]/channels/route";
import * as r_agents_id_conversations_d25b2a from "@/lib/routes/agents/[id]/conversations/route";
import * as r_agents_id_conversations_cid_d5bff9 from "@/lib/routes/agents/[id]/conversations/[cid]/route";
import * as r_agents_id_duplicate_f707ca from "@/app/api/agents/[id]/duplicate/route";
import * as r_agents_id_export_965bc1 from "@/lib/routes/agents/[id]/export/route";
import * as r_agents_id_feedback_5edda8 from "@/lib/routes/agents/[id]/feedback/route";
import * as r_agents_id_files_661538 from "@/app/api/agents/[id]/files/route";
import * as r_agents_id_files_fid_fd2cf1 from "@/lib/routes/agents/[id]/files/[fid]/route";
import * as r_agents_id_integrations_08a991 from "@/lib/routes/agents/[id]/integrations/route";
import * as r_agents_id_knowledge_7b7cc9 from "@/app/api/agents/[id]/knowledge/route";
import * as r_agents_id_mcp_d2bc12 from "@/app/api/agents/[id]/mcp/route";
import * as r_agents_id_mcp_sid_78ebbb from "@/app/api/agents/[id]/mcp/[sid]/route";
import * as r_agents_id_memories_mid_7d705b from "@/lib/routes/agents/[id]/memories/[mid]/route";
import * as r_agents_id_messages_8a7a03 from "@/app/api/agents/[id]/messages/route";
import * as r_agents_id_qa_5004b2 from "@/lib/routes/agents/[id]/qa/route";
import * as r_agents_id_qa_qid_a9eb55 from "@/lib/routes/agents/[id]/qa/[qid]/route";
import * as r_agents_id_quality_302edf from "@/app/api/agents/[id]/quality/route";
import * as r_agents_id_replay_b0e48a from "@/app/api/agents/[id]/replay/route";
import * as r_agents_id_secrets_bd1de9 from "@/lib/routes/agents/[id]/secrets/route";
import * as r_agents_id_sources_33c757 from "@/lib/routes/agents/[id]/sources/route";
import * as r_agents_id_suggestions_f50857 from "@/lib/routes/agents/[id]/suggestions/route";
import * as r_agents_id_tests_1980c7 from "@/lib/routes/agents/[id]/tests/route";
import * as r_agents_id_tests_tid_2735cd from "@/lib/routes/agents/[id]/tests/[tid]/route";
import * as r_agents_id_tests_tid_run_680be1 from "@/app/api/agents/[id]/tests/[tid]/run/route";
import * as r_agents_id_versions_03f82a from "@/lib/routes/agents/[id]/versions/route";
import * as r_agents_id_versions_vid_50c54f from "@/lib/routes/agents/[id]/versions/[vid]/route";
import * as r_agents_id_widgets_6a1296 from "@/lib/routes/agents/[id]/widgets/route";

export const routes: Record<string, unknown> = {
  "/api/agents": r_agents_1cb913,
  "/api/agents/[id]": r_agents_id_7845c4,
  "/api/agents/[id]/ab": r_agents_id_ab_e53462,
  "/api/agents/[id]/access": r_agents_id_access_8dfd2c,
  "/api/agents/[id]/analytics": r_agents_id_analytics_40808b,
  "/api/agents/[id]/approvals": r_agents_id_approvals_665539,
  "/api/agents/[id]/approvals/[aid]": r_agents_id_approvals_aid_7c3157,
  "/api/agents/[id]/blocked": r_agents_id_blocked_b14162,
  "/api/agents/[id]/channels": r_agents_id_channels_cdad02,
  "/api/agents/[id]/conversations": r_agents_id_conversations_d25b2a,
  "/api/agents/[id]/conversations/[cid]": r_agents_id_conversations_cid_d5bff9,
  "/api/agents/[id]/duplicate": r_agents_id_duplicate_f707ca,
  "/api/agents/[id]/export": r_agents_id_export_965bc1,
  "/api/agents/[id]/feedback": r_agents_id_feedback_5edda8,
  "/api/agents/[id]/files": r_agents_id_files_661538,
  "/api/agents/[id]/files/[fid]": r_agents_id_files_fid_fd2cf1,
  "/api/agents/[id]/integrations": r_agents_id_integrations_08a991,
  "/api/agents/[id]/knowledge": r_agents_id_knowledge_7b7cc9,
  "/api/agents/[id]/mcp": r_agents_id_mcp_d2bc12,
  "/api/agents/[id]/mcp/[sid]": r_agents_id_mcp_sid_78ebbb,
  "/api/agents/[id]/memories/[mid]": r_agents_id_memories_mid_7d705b,
  "/api/agents/[id]/messages": r_agents_id_messages_8a7a03,
  "/api/agents/[id]/qa": r_agents_id_qa_5004b2,
  "/api/agents/[id]/qa/[qid]": r_agents_id_qa_qid_a9eb55,
  "/api/agents/[id]/quality": r_agents_id_quality_302edf,
  "/api/agents/[id]/replay": r_agents_id_replay_b0e48a,
  "/api/agents/[id]/secrets": r_agents_id_secrets_bd1de9,
  "/api/agents/[id]/sources": r_agents_id_sources_33c757,
  "/api/agents/[id]/suggestions": r_agents_id_suggestions_f50857,
  "/api/agents/[id]/tests": r_agents_id_tests_1980c7,
  "/api/agents/[id]/tests/[tid]": r_agents_id_tests_tid_2735cd,
  "/api/agents/[id]/tests/[tid]/run": r_agents_id_tests_tid_run_680be1,
  "/api/agents/[id]/versions": r_agents_id_versions_03f82a,
  "/api/agents/[id]/versions/[vid]": r_agents_id_versions_vid_50c54f,
  "/api/agents/[id]/widgets": r_agents_id_widgets_6a1296,
};

// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_social_accounts_62f0dd from "@/app/api/social/accounts/route";
import * as r_social_accounts_id_b1fd01 from "@/lib/routes/social/accounts/[id]/route";
import * as r_social_accounts_id_slots_45accc from "@/lib/routes/social/accounts/[id]/slots/route";
import * as r_social_ai_b37697 from "@/app/api/social/ai/route";
import * as r_social_analytics_184b78 from "@/app/api/social/analytics/route";
import * as r_social_best_times_bfc46a from "@/app/api/social/best-times/route";
import * as r_social_bootstrap_b11ad2 from "@/app/api/social/bootstrap/route";
import * as r_social_inbox_fa60cb from "@/app/api/social/inbox/route";
import * as r_social_inbox_id_0adc55 from "@/lib/routes/social/inbox/[id]/route";
import * as r_social_library_61da48 from "@/app/api/social/library/route";
import * as r_social_library_id_5d0e3f from "@/lib/routes/social/library/[id]/route";
import * as r_social_people_08bc07 from "@/app/api/social/people/route";
import * as r_social_posts_ed7cbf from "@/app/api/social/posts/route";
import * as r_social_posts_id_a68814 from "@/lib/routes/social/posts/[id]/route";
import * as r_social_posts_bulk_217b58 from "@/app/api/social/posts/bulk/route";
import * as r_social_queue_next_bd899b from "@/app/api/social/queue-next/route";
import * as r_social_reports_c152eb from "@/app/api/social/reports/route";
import * as r_social_shorten_877782 from "@/app/api/social/shorten/route";
import * as r_social_tags_a1a5ee from "@/app/api/social/tags/route";
import * as r_social_upload_84f439 from "@/app/api/social/upload/route";

export const routes: Record<string, unknown> = {
  "/api/social/accounts": r_social_accounts_62f0dd,
  "/api/social/accounts/[id]": r_social_accounts_id_b1fd01,
  "/api/social/accounts/[id]/slots": r_social_accounts_id_slots_45accc,
  "/api/social/ai": r_social_ai_b37697,
  "/api/social/analytics": r_social_analytics_184b78,
  "/api/social/best-times": r_social_best_times_bfc46a,
  "/api/social/bootstrap": r_social_bootstrap_b11ad2,
  "/api/social/inbox": r_social_inbox_fa60cb,
  "/api/social/inbox/[id]": r_social_inbox_id_0adc55,
  "/api/social/library": r_social_library_61da48,
  "/api/social/library/[id]": r_social_library_id_5d0e3f,
  "/api/social/people": r_social_people_08bc07,
  "/api/social/posts": r_social_posts_ed7cbf,
  "/api/social/posts/[id]": r_social_posts_id_a68814,
  "/api/social/posts/bulk": r_social_posts_bulk_217b58,
  "/api/social/queue-next": r_social_queue_next_bd899b,
  "/api/social/reports": r_social_reports_c152eb,
  "/api/social/shorten": r_social_shorten_877782,
  "/api/social/tags": r_social_tags_a1a5ee,
  "/api/social/upload": r_social_upload_84f439,
};

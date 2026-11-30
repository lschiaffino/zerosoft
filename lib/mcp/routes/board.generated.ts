// Generado por scripts/mcp-catalog.mjs: no editar a mano.
import * as r_board_comments_id_da96a0 from "@/app/api/board/comments/[id]/route";
import * as r_board_items_d4a2d4 from "@/app/api/board/items/route";
import * as r_board_items_id_comments_74c441 from "@/app/api/board/items/[id]/comments/route";
import * as r_board_items_id_subscribe_30ba8f from "@/app/api/board/items/[id]/subscribe/route";
import * as r_board_items_id_vote_337126 from "@/app/api/board/items/[id]/vote/route";

export const routes: Record<string, unknown> = {
  "/api/board/comments/[id]": r_board_comments_id_da96a0,
  "/api/board/items": r_board_items_d4a2d4,
  "/api/board/items/[id]/comments": r_board_items_id_comments_74c441,
  "/api/board/items/[id]/subscribe": r_board_items_id_subscribe_30ba8f,
  "/api/board/items/[id]/vote": r_board_items_id_vote_337126,
};

/**
 * find_features: qué puede hacer el producto y dónde está (ajustes, apps,
 * migraciones desde otras herramientas). Solo lo que la persona puede abrir.
 * Ver lib/assistant/knowledge.ts.
 */
import { z } from 'zod';
import { findFeatures } from './knowledge';
import { readTool, type AssistantTool } from './registry';

export const knowledgeTools: AssistantTool[] = [
  readTool({
    name: 'find_features',
    app: null,
    description:
      "Search zerosoft's own features: apps, settings pages and sections, integrations, and imports or migrations from other tools (Periskope, HubSpot, Notion, Calendly...). Tolerates misspellings (persikope or periscope find Periskope). Use it for 'can zerosoft do X', 'where is X', 'how do I set up X', 'migrate from X' and for any product or tool name you do not recognise, BEFORE saying you do not know it. Pass a few keywords (the feature or tool name), not a whole sentence. Returns title, where it is, what it does and a link.",
    input: z.object({ query: z.string().trim().min(1).max(200) }),
    run: async (ctx, { query }) => {
      const results = await findFeatures(ctx.user, ctx.locale, query);
      return {
        results,
        note: results.length
          ? 'Answer with what it does (use about and details), where it is (where) and a Markdown link to href. If several apps apply (for example Lines and Inbox for chats), mention each.'
          : 'Nothing matched in the apps this person can use. Try one other keyword; if still nothing, say the feature was not found and treat it as a feature request.',
      };
    },
  }),
];

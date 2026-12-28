import { z } from 'zod';

/** Reglas de un link, al crearlo y al cambiarlo. */
export const linkSchema = z.object({
  name: z.string().max(120).optional(),
  recipientEmail: z.string().max(254).nullable().optional(),
  requireEmail: z.boolean().optional(),
  verifyEmail: z.boolean().optional(),
  passcode: z.string().max(100).nullable().optional(),
  expiresAt: z.string().max(40).nullable().optional(),
  allowDownload: z.boolean().optional(),
  accessMode: z.enum(['none', 'allow', 'block']).optional(),
  accessList: z.array(z.string().max(300)).max(1000).optional(),
  watermark: z.boolean().optional(),
  ndaTemplateId: z.string().max(60).nullable().optional(),
  /** Acuerdo de un clic antes de ver; vacío lo saca. */
  agreement: z.string().max(10000).optional(),
  message: z.string().max(1000).optional(),
  buttonLabel: z.string().max(200).optional(),
  buttonUrl: z.string().max(2000).optional(),
  notify: z.boolean().optional(),
  useBranding: z.boolean().optional(),
  disabled: z.boolean().optional(),
});

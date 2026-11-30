import { z } from 'zod';

/**
 * zod 4 runs a field's .default()/.catch() even when the key is missing and the field is wrapped
 * in .optional() or .partial() (zod 3 left the key out). For PATCH bodies and optional settings a
 * missing key must stay missing, or a partial update resets fields it didn't send.
 *
 * keepMissing(s): like s.optional(), but a missing key stays undefined (an invalid value still
 * falls back to the .catch() value).
 */
export function keepMissing<T extends z.ZodType>(schema: T): z.ZodOptional<T> {
  // The union answers undefined before the default runs; .optional() leaves the key out of the result.
  return z.union([z.undefined(), schema]).optional() as unknown as z.ZodOptional<T>;
}

/** patchOf(s): like s.partial(), but keys the request didn't send stay out of the result. */
export function patchOf<S extends z.ZodObject>(schema: S): ReturnType<S['partial']> {
  const shape: Record<string, z.ZodType> = {};
  for (const [key, field] of Object.entries(schema.shape as Record<string, z.ZodType>)) {
    shape[key] = field._zod.optin ? keepMissing(field) : field.optional();
  }
  return schema.extend(shape) as unknown as ReturnType<S['partial']>;
}

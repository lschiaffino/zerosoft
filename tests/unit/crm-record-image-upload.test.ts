import { afterEach, describe, expect, it, vi } from 'vitest';
import { countMarkdownImages, isImageRecordType, uploadRecordImage } from '@/lib/crm-record-image-upload';
import { NOTE_IMAGES_MAX } from '@/lib/crm-note-format';

const png = (size = 10, type = 'image/png') => new File([new Uint8Array(size)], 'a.png', { type });
const rec = { type: 'contact' as const, id: 'c1' };

afterEach(() => vi.unstubAllGlobals());

describe('crm-record-image-upload', () => {
  it('knows which records keep their own images', () => {
    expect(['contact', 'company', 'deal', 'ticket', 'lead', 'objectRecord'].every(isImageRecordType)).toBe(true);
    expect(isImageRecordType('object')).toBe(false);
    expect(isImageRecordType('task')).toBe(false);
  });

  it('counts markdown images, not links', () => {
    expect(countMarkdownImages('a ![x](/api/files/1/a.png) [link](https://x.test) ![](/api/files/2/b.png)')).toBe(2);
    expect(countMarkdownImages('')).toBe(0);
  });

  it('rejects a wrong type, a heavy file and one over the limit before uploading', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await uploadRecordImage(png(10, 'text/plain'), rec, '', NOTE_IMAGES_MAX, 'note_images_max')).toEqual({ ok: false, error: 'email_image_type' });
    expect(await uploadRecordImage(png(10, 'image/svg+xml'), rec, '', NOTE_IMAGES_MAX, 'note_images_max')).toEqual({ ok: false, error: 'email_image_type' });
    expect(await uploadRecordImage(png(1024 * 1024 + 1), rec, '', NOTE_IMAGES_MAX, 'note_images_max')).toEqual({ ok: false, error: 'email_image_too_large' });
    const full = Array.from({ length: NOTE_IMAGES_MAX }, (_, i) => `![i](/api/files/${i}/a.png)`).join('\n');
    expect(await uploadRecordImage(png(), rec, full, NOTE_IMAGES_MAX, 'note_images_max')).toEqual({ ok: false, error: 'note_images_max' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uploads for the record and returns an image for the editor, or the error code', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ url: '/api/files/f1/a.png', filename: 'a.png' }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'not_found' }), { status: 404 }))
      .mockRejectedValueOnce(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);
    expect(await uploadRecordImage(png(), rec, '', NOTE_IMAGES_MAX, 'note_images_max')).toEqual({
      ok: true,
      result: { url: '/api/files/f1/a.png', filename: 'a.png', image: true },
    });
    const form = fetchMock.mock.calls[0][1].body as FormData;
    expect(form.get('recordType')).toBe('contact');
    expect(form.get('recordId')).toBe('c1');
    expect(await uploadRecordImage(png(), rec, '', NOTE_IMAGES_MAX, 'note_images_max')).toEqual({ ok: false, error: 'not_found' });
    expect(await uploadRecordImage(png(), rec, '', NOTE_IMAGES_MAX, 'note_images_max')).toEqual({ ok: false, error: undefined });
  });
});

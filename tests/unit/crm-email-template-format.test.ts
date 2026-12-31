import { describe, expect, it } from 'vitest';
import { createEmailTemplate, getEmailTemplate, renderEmailTemplate, updateEmailTemplate } from '@/lib/crm-email';
import { templateCreateSchema, templatePreviewSchema } from '@/lib/crm-email-schema';
import { makeUser } from './helpers';

/** Formato en plantillas y snippets de email: el cuerpo en markdown y las variables como texto literal. */
describe('plantillas de email con formato', () => {
  it('guarda el formato; las de antes siguen en texto plano', async () => {
    const u = await makeUser('tplfmt');
    const plain = await createEmailTemplate(u.id, u.id, { name: 'Plana', subject: 'Hola', body: 'Precio: 2 * 3' });
    expect(plain.body_format).toBe('text');
    expect(plain.body).toBe('Precio: 2 * 3');
    const rich = await createEmailTemplate(u.id, u.id, { name: 'Rica', subject: 'Hola', body: 'Hola {{contact.first_name | there}}, es **final**.', bodyFormat: 'md' });
    expect(rich.body_format).toBe('md');
    // Las variables, con su valor por defecto, quedan intactas.
    expect(rich.body).toBe('Hola {{contact.first_name | there}}, es **final**.');
    const snippet = await createEmailTemplate(u.id, u.id, { kind: 'snippet', name: 'Firma', body: '[Agenda](https://example.com/agenda)', bodyFormat: 'md' });
    expect(snippet).toMatchObject({ kind: 'snippet', body_format: 'md', subject: '' });
  });

  it('el markdown se guarda sin HTML crudo ni links peligrosos', async () => {
    const u = await makeUser('tplclean');
    const t = await createEmailTemplate(u.id, u.id, { name: 'X', body: 'Hola <script>alert(1)</script> [clic](javascript:alert(1)) **vos**', bodyFormat: 'md' });
    expect(t.body).not.toContain('<script');
    expect(t.body).not.toContain('javascript:');
    expect(t.body).toContain('**vos**');
  });

  it('editar: el formato cambia solo junto con el cuerpo', async () => {
    const u = await makeUser('tplupd');
    const t = await createEmailTemplate(u.id, u.id, { name: 'Vieja', subject: 'S', body: 'Texto plano' });
    // Renombrar no toca el cuerpo ni cómo se lee.
    const renamed = await updateEmailTemplate(u.id, t.id, { name: 'Nueva', bodyFormat: 'md' });
    expect(renamed).toMatchObject({ name: 'Nueva', body: 'Texto plano', body_format: 'text' });
    // Guardarla desde el editor con formato la pasa a markdown.
    const rich = await updateEmailTemplate(u.id, t.id, { body: 'Texto **con** formato', bodyFormat: 'md' });
    expect(rich).toMatchObject({ body: 'Texto **con** formato', body_format: 'md' });
    // Un PATCH del cuerpo sin formato (la API de siempre) no la devuelve a texto plano por accidente.
    const again = await updateEmailTemplate(u.id, t.id, { body: 'Otro **cuerpo**' });
    expect(again).toMatchObject({ body: 'Otro **cuerpo**', body_format: 'md' });
    expect((await getEmailTemplate(u.id, t.id))?.body_format).toBe('md');
  });

  it('variables en una plantilla con formato: el valor entra como texto literal', () => {
    const ctx = { contact: { first_name: 'Ana *la* [jefa]', last_name: '', email: 'ana@client.test', job_title: '' }, company: { name: 'A_B <Corp>' } };
    const md = renderEmailTemplate('Hola **{{contact.first_name}}** de {{contact.company}}', ctx, { markdown: true });
    expect(md.text).toBe('Hola **Ana \\*la\\* \\[jefa\\]** de A_B \\<Corp\\>');
    // En texto plano no se toca nada.
    expect(renderEmailTemplate('Hola {{contact.first_name}}', ctx).text).toBe('Hola Ana *la* [jefa]');
    // El valor por defecto es parte de la plantilla: va como está, y lo que falta se avisa igual.
    const fallback = renderEmailTemplate('Hola {{contact.job_title | **colega**}} {{deal.name}}', ctx, { markdown: true });
    expect(fallback.text).toBe('Hola **colega** ');
    expect(fallback.missing).toEqual(['deal.name']);
  });

  it('los esquemas aceptan bodyFormat text o md', () => {
    expect(templateCreateSchema.safeParse({ name: 'A', body: 'x', bodyFormat: 'md' }).success).toBe(true);
    expect(templateCreateSchema.safeParse({ name: 'A', body: 'x', bodyFormat: 'html' }).success).toBe(false);
    expect(templatePreviewSchema.safeParse({ body: 'x', bodyFormat: 'md' }).success).toBe(true);
  });
});

describe('markdown a texto plano: lo escapado es literal', () => {
  it('un par de asteriscos escapados no se toma por cursiva', async () => {
    const { noteMarkdownToText } = await import('@/lib/crm-note-format');
    expect(noteMarkdownToText('Hola Gabi \\*VIP\\*, es **final**.')).toBe('Hola Gabi *VIP*, es final.');
    expect(noteMarkdownToText('a\\_b \\_c\\_ y _cursiva_')).toBe('a_b _c_ y cursiva');
    expect(noteMarkdownToText('\\[no es link\\](x) y 2 \\* 3 \\* 4')).toBe('[no es link](x) y 2 * 3 * 4');
    expect(noteMarkdownToText('C:\\\\temp \\<b\\>')).toBe('C:\\temp <b>');
  });
});

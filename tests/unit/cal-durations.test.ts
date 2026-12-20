import { describe, expect, it } from 'vitest';
import {
  createBooking,
  createEventType,
  getAvailableDays,
  getAvailableSlots,
  getOrCreateCalendarUser,
  rescheduleBooking,
  setAvailability,
  updateEventType,
  CalendarError,
} from '@/lib/calendar';
import {
  bookingMinutes,
  durationListLabel,
  durationOptionsOf,
  normalizeDurationOptions,
  rescheduleDuration,
  resolveDuration,
} from '@/lib/calendar-durations';
import { bookingCreateSchema, eventTypeUpdateSchema } from '@/lib/calendar-schema';
import { makeUser } from './helpers';

function nextMonday(minDaysAhead = 2): string {
  const d = new Date(Date.now() + minDaysAhead * 86_400_000);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

const base = { duration_min: 30, bookingRulesParsed: { durationOptions: [60, 15, 15, 30, 3, 999] }, seats: 0, one_off_times: null };
const times = (slots: Array<{ start: Date }>) => slots.map((s) => s.start.toISOString().slice(11, 16));

describe('Cal: varias duraciones (puro)', () => {
  it('limpia la lista: válidas, sin repetidos ni la principal, ordenadas', () => {
    expect(normalizeDurationOptions([60, 15, 15, 30, 3, 999, '45'], 30)).toEqual([15, 60]);
    expect(normalizeDurationOptions('nope', 30)).toEqual([]);
    expect(durationOptionsOf(base)).toEqual([15, 30, 60]);
    expect(durationOptionsOf({ ...base, bookingRulesParsed: {} })).toEqual([30]);
  });

  it('un evento grupal o una reunión única ofrecen solo la principal', () => {
    expect(durationOptionsOf({ ...base, seats: 5 })).toEqual([30]);
    expect(durationOptionsOf({ ...base, one_off_times: '["2030-01-01T10:00:00.000Z"]' })).toEqual([30]);
  });

  it('resuelve la duración pedida y rechaza una que no se ofrece', () => {
    expect(resolveDuration(base)).toBe(30);
    expect(resolveDuration(base, 60)).toBe(60);
    expect(resolveDuration(base, 45)).toBeNull();
    expect(resolveDuration({ ...base, seats: 5 }, 60)).toBeNull();
  });

  it('al reprogramar mantiene el largo de la reserva solo si el evento lo sigue ofreciendo', () => {
    const b = { starts_at: '2030-01-01T10:00:00.000Z', ends_at: '2030-01-01T11:00:00.000Z' };
    expect(bookingMinutes(b)).toBe(60);
    expect(rescheduleDuration(base, b)).toBe(60);
    expect(rescheduleDuration({ ...base, bookingRulesParsed: {} }, b)).toBe(30);
  });

  it('arma la lista legible por idioma', () => {
    expect(durationListLabel([15, 30, 60], 'en')).toMatch(/15.*30.*60/);
    expect(durationListLabel([15, 30, 60], 'es')).toContain(' o ');
    expect(durationListLabel([30], 'en')).toBe('30');
  });

  it('el schema acepta las opciones y la duración elegida dentro del rango', () => {
    expect(eventTypeUpdateSchema.safeParse({ bookingRules: { durationOptions: [15, 60] } }).success).toBe(true);
    expect(eventTypeUpdateSchema.safeParse({ bookingRules: { durationOptions: [1] } }).success).toBe(false);
    const ok = { eventTypeId: 'x', email: 'a@b.co', name: 'A', start: '2030-01-01T10:00:00Z' };
    expect(bookingCreateSchema.safeParse({ ...ok, durationMin: 60 }).success).toBe(true);
    expect(bookingCreateSchema.safeParse({ ...ok, durationMin: 0 }).success).toBe(false);
  });
});

describe('Cal: varias duraciones (motor)', () => {
  async function setup() {
    const user = await makeUser('durations');
    await getOrCreateCalendarUser(user.id);
    const et = await createEventType(user.id, {
      slug: `dur-${crypto.randomUUID().slice(0, 6)}`,
      title: 'Demo',
      durationMin: 30,
      active: true,
      bookingRules: { durationOptions: [60] },
    } as Parameters<typeof createEventType>[1]);
    await setAvailability(et.id, { rules: [{ dayOfWeek: 1, startTime: '09:00', endTime: '11:00' }] });
    return et;
  }

  it('los slots salen con el largo elegido y los inicios de la duración principal', async () => {
    const et = await setup();
    const day = nextMonday();
    expect(times(await getAvailableSlots(et.id, 'UTC', day))).toEqual(['09:00', '09:30', '10:00', '10:30']);
    const long = await getAvailableSlots(et.id, 'UTC', day, { durationMin: 60 });
    expect(times(long)).toEqual(['09:00', '09:30', '10:00']);
    expect(long[0].end.getTime() - long[0].start.getTime()).toBe(60 * 60_000);
    // Una duración que el evento no ofrece: sin horarios ni días.
    expect(await getAvailableSlots(et.id, 'UTC', day, { durationMin: 45 })).toEqual([]);
    expect(await getAvailableDays(et.id, 'UTC', day.slice(0, 7), { durationMin: 45 })).toEqual([]);
  });

  it('la reserva guarda su largo, ocupa la agenda entera y se reprograma con el mismo largo', async () => {
    const et = await setup();
    const day = nextMonday();
    const booking = await createBooking({
      eventTypeId: et.id,
      email: 'guest@example.com',
      name: 'Guest',
      start: `${day}T09:00:00.000Z`,
      timezone: 'UTC',
      durationMin: 60,
    });
    expect(bookingMinutes(booking)).toBe(60);
    // 09:30 queda tomado por la reserva de una hora.
    expect(times(await getAvailableSlots(et.id, 'UTC', day))).toEqual(['10:00', '10:30']);
    // Al reprogramar, la agenda se calcula con su hora entera.
    expect(times(await getAvailableSlots(et.id, 'UTC', day, { excludeBookingId: booking.id }))).toEqual(['09:00', '09:30', '10:00']);
    const moved = await rescheduleBooking(booking.id, new Date(`${day}T10:00:00.000Z`));
    expect(bookingMinutes(moved)).toBe(60);

    await expect(
      createBooking({ eventTypeId: et.id, email: 'g2@example.com', name: 'G2', start: `${day}T09:00:00.000Z`, durationMin: 45 }),
    ).rejects.toMatchObject({ code: 'invalid_duration' } satisfies Partial<CalendarError>);
  });

  it('si el anfitrión saca la opción, reprogramar usa la duración principal', async () => {
    const et = await setup();
    const day = nextMonday();
    const booking = await createBooking({
      eventTypeId: et.id,
      email: 'guest@example.com',
      name: 'Guest',
      start: `${day}T09:00:00.000Z`,
      durationMin: 60,
    });
    await updateEventType(et.user_id, et.id, { bookingRules: {} });
    const moved = await rescheduleBooking(booking.id, new Date(`${day}T10:30:00.000Z`));
    expect(bookingMinutes(moved)).toBe(30);
  });
});

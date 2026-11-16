// Exact money arithmetic in minor units (tyiyn: 1 som = 100 tyiyn). Never floats.
export function assertCents(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError('Сумма должна быть неотрицательным целым числом тыйынов.');
  return value;
}
export function lineTotal(unitCents, quantity) {
  assertCents(unitCents);
  if (!Number.isInteger(quantity) || quantity < 1) throw new RangeError('Количество должно быть целым положительным числом.');
  return assertCents(unitCents * quantity);
}
/**
 * Equal split with deterministic remainder distribution: the first
 * (total mod guests) shares get one extra minor unit, so the shares always
 * add up to exactly the total. 100100 / 3 -> [33367, 33367, 33366].
 */
export function splitEqual(totalCents, guests) {
  assertCents(totalCents);
  if (!Number.isInteger(guests) || guests < 1 || guests > 50) throw new RangeError('Количество гостей: от 1 до 50.');
  const base = Math.floor(totalCents / guests), remainder = totalCents % guests;
  return Array.from({length: guests}, (_, index) => base + (index < remainder ? 1 : 0));
}
/** "1 234,50 сом" — whole soms omit ",00". */
export function formatSom(cents) {
  assertCents(cents);
  const whole = Math.floor(cents / 100), fraction = cents % 100;
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${grouped}${fraction ? ',' + String(fraction).padStart(2, '0') : ''} сом`;
}

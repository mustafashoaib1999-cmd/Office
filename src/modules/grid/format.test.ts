import { describe, expect, it } from 'vitest';
import { formatValue, bumpDecimals, isDateFormat, dateToSerial } from './format';

const f = (v: unknown, fmt?: string) => formatValue(v, fmt).text;

describe('number formats', () => {
  it('General', () => {
    expect(f(0)).toBe('0');
    expect(f(1234.5)).toBe('1234.5');
    expect(f(1 / 3)).toBe('0.3333333333');
    expect(f(-42)).toBe('-42');
    expect(f(123456789012345)).toBe('1.23457E+14');
    expect(f(true)).toBe('TRUE');
    expect(f('abc')).toBe('abc');
  });
  it('digits, thousands, decimals, percent, currency', () => {
    expect(f(1234.567, '#,##0.00')).toBe('1,234.57');
    expect(f(-1234.567, '#,##0.00')).toBe('-1,234.57');
    expect(f(0.5, '0%')).toBe('50%');
    expect(f(0.1234, '0.00%')).toBe('12.34%');
    expect(f(5, '"$"#,##0.00')).toBe('$5.00');
    expect(f(-5, '"$"#,##0.00;("$"#,##0.00)')).toBe('($5.00)');
    expect(f(3.14159, '0.0')).toBe('3.1');
    expect(f(0.5, '#.##')).toBe('.5');
    expect(f(7, '000')).toBe('007');
    expect(f(12345, '0.00E+00')).toBe('1.23E+04');
    expect(f(1500000, '#,##0,"K"')).toBe('1,500K');
    expect(formatValue(-3, '0;[Red]-0')).toEqual({ text: '-3', color: '#FF0000' });
    expect(f(0, '0;-0;"zero"')).toBe('zero');
    expect(f('hi', '0;-0;0;"<"@">"')).toBe('<hi>');
  });
  it('dates and times', () => {
    const d = dateToSerial(2024, 3, 5, 14, 7, 9);
    expect(isDateFormat('yyyy-mm-dd')).toBe(true);
    expect(isDateFormat('#,##0.00')).toBe(false);
    expect(f(d, 'yyyy-mm-dd')).toBe('2024-03-05');
    expect(f(d, 'm/d/yyyy')).toBe('3/5/2024');
    expect(f(d, 'dddd, mmmm d, yyyy')).toBe('Tuesday, March 5, 2024');
    expect(f(d, 'h:mm:ss AM/PM')).toBe('2:07:09 PM');
    expect(f(d, 'hh:mm')).toBe('14:07');
    expect(f(1.5, '[h]:mm')).toBe('36:00');
    expect(f(dateToSerial(2024, 1, 1), 'd-mmm-yy')).toBe('1-Jan-24');
  });
  it('increase / decrease decimal', () => {
    expect(bumpDecimals(undefined, 1, 3)).toBe('0.0');
    expect(bumpDecimals('0.00', 1, 0)).toBe('0.000');
    expect(bumpDecimals('#,##0.00', -1, 0)).toBe('#,##0.0');
    expect(bumpDecimals('0.0', -1, 0)).toBe('0');
    expect(bumpDecimals('0%', 1, 0)).toBe('0.0%');
  });
});

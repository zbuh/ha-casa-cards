import { describe, expect, it } from 'vitest';
import { shortValue } from '../src/cards/casa-top-card';

describe('top card short value', () => {
  it('takes the short value after the last " · "', () => {
    expect(shortValue('Baterias · 2')).toBe('2');
    expect(shortValue('Zoe · 18 %')).toBe('18%');
    expect(shortValue('Quarto a dormir · 1h 20')).toBe('1h20');
    expect(shortValue('Natal · faltam 8 dias')).toBe('8');
    expect(shortValue('Excedente · 12 kWh')).toBe('12kWh'.length <= 5 ? '12kWh' : '12');
    expect(shortValue('Modo férias')).toBe('');
    expect(shortValue('QRevo · sem água')).toBe('');
  });
});

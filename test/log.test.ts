import { describe, expect, it } from 'vitest';
import { cleanEvents, mergeOpenClose } from '../src/cards/casa-log-card';

const e = (entity_id: string, state: string, when: number) => ({ entity_id, state, when });

describe('log cleaning', () => {
  it('drops unknown/unavailable and the return to the same state', () => {
    const out = cleanEvents([
      e('binary_sensor.leak', 'off', 1),
      e('binary_sensor.leak', 'unknown', 2),
      e('binary_sensor.leak', 'off', 3),
      e('cover.gate', 'open', 4),
      e('cover.gate', 'unavailable', 5),
      e('cover.gate', 'closed', 6),
    ]);
    expect(out.map((x) => `${x.entity_id}=${x.state}@${x.when}`)).toEqual(['cover.gate=closed@6', 'cover.gate=open@4', 'binary_sensor.leak=off@1']);
  });
  it('with nothing known before: a return to a resting state is dropped, a wet leak is kept', () => {
    const out = cleanEvents([e('binary_sensor.leak', 'unknown', 1), e('binary_sensor.leak', 'off', 2), e('binary_sensor.leak2', 'unavailable', 1), e('binary_sensor.leak2', 'on', 2)]);
    expect(out.map((x) => `${x.entity_id}=${x.state}`)).toEqual(['binary_sensor.leak2=on']);
  });
  it('keeps real changes, newest first, and drops repeats', () => {
    const out = cleanEvents([e('person.a', 'home', 1), e('person.a', 'home', 2), e('person.a', 'not_home', 3)]);
    expect(out.map((x) => x.state)).toEqual(['not_home', 'home']);
  });
  it('merges open → closed into one row with the duration', () => {
    const out = mergeOpenClose(cleanEvents([e('binary_sensor.door', 'on', 100), e('binary_sensor.door', 'off', 460), e('cover.gate', 'opening', 500), e('cover.gate', 'open', 520), e('cover.gate', 'closing', 600), e('cover.gate', 'closed', 640), e('person.a', 'home', 700)]));
    expect(out.map((x) => `${x.entity_id}=${x.state}/${x.duration ?? '-'}`)).toEqual(['person.a=home/-', 'cover.gate=open/140', 'binary_sensor.door=on/360']);
  });
});

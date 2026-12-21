import { describe, it, expect } from 'vitest';
import { matchSlashCommands, SLASH_COMMANDS } from './askSlash';

const ids = (d: string) => matchSlashCommands(d)?.map(c => c.id) ?? null;

describe('matchSlashCommands', () => {
  it('lists every command for a bare slash', () => {
    expect(ids('/')).toEqual(SLASH_COMMANDS.map(c => c.id));
  });

  it('narrows as the command is typed', () => {
    expect(ids('/s')).toEqual(['saved', 'schedule']);
    expect(ids('/sa')).toEqual(['saved']);
    expect(ids('/SCH')).toEqual(['schedule']);
  });

  it('is closed for anything that is not a command being typed', () => {
    expect(ids('')).toBeNull();
    expect(ids('what about /saved')).toBeNull();
    expect(ids('/saved ')).toBeNull();
    expect(ids('/2026')).toBeNull();
  });
});

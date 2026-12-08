import { describe, it, expect } from 'vitest';
import { TASK_PRESETS } from './presets';
import { TASK_KINDS, MAX_PROMPT, type TriggerConfig } from './tasks';
import { EXPLORE_PROMPT_DEFAULT, MODERATE_PROMPT_DEFAULT, RELATE_PROMPT_DEFAULT } from './prompts';

// The gallery is data, and data ships wrong quietly: a duplicated id, a prompt
// over the limit the write path clamps to, a trigger field that no longer
// exists. These tests pin the shape so a preset edit cannot half-apply.

const TRIGGER_KEYS = new Set(Object.keys({
  onAdminRequest: true, onCommentCount: 0, onSaveCount: 0, scheduledTopN: 0,
  enforce: false, autoPublish: 'admin', relateWindowHours: 24, relateTopSites: 8,
  relateTopSaved: 10, relateCrossSiteOnly: true,
} as TriggerConfig));

describe('TASK_PRESETS', () => {
  it('has unique ids and valid kinds', () => {
    const ids = TASK_PRESETS.map(p => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of TASK_PRESETS) expect(TASK_KINDS).toContain(p.kind);
  });

  it('offers at least one preset per kind', () => {
    for (const kind of TASK_KINDS) {
      expect(TASK_PRESETS.filter(p => p.kind === kind).length).toBeGreaterThan(0);
    }
  });

  it('every prompt fits the storage limit and every blurb is a line', () => {
    for (const p of TASK_PRESETS) {
      expect(p.prompt.trim().length).toBeGreaterThan(100);
      expect(p.prompt.length).toBeLessThanOrEqual(MAX_PROMPT);
      expect(p.blurb.length).toBeGreaterThan(10);
      expect(p.blurb).not.toContain('\n');
      expect(p.label.length).toBeGreaterThan(2);
    }
  });

  it('trigger patches only name fields that exist', () => {
    for (const p of TASK_PRESETS) {
      for (const key of Object.keys(p.trigger)) {
        expect(TRIGGER_KEYS.has(key), `${p.id} sets unknown trigger field ${key}`).toBe(true);
      }
    }
  });

  it('no moderate preset recommends enforcement', () => {
    // Shadow mode first is a product decision (lib/ai/moderate.ts), and the
    // gallery must not make it on the operator's behalf.
    for (const p of TASK_PRESETS.filter(p => p.kind === 'moderate')) {
      expect(p.trigger.enforce).toBe(false);
    }
  });

  it('the first preset of each kind is the kind default, so the two cannot drift', () => {
    const firstOf = (kind: string) => TASK_PRESETS.find(p => p.kind === kind)!.prompt;
    expect(firstOf('explore')).toBe(EXPLORE_PROMPT_DEFAULT);
    expect(firstOf('moderate')).toBe(MODERATE_PROMPT_DEFAULT);
    expect(firstOf('relate')).toBe(RELATE_PROMPT_DEFAULT);
  });

  it('the moderate screens keep the verdict vocabulary the format appends', () => {
    // MODERATE_FORMAT lists exactly allow/review/hide; a preset that names a
    // fourth verdict, or promises delete/ban, would produce replies the parser
    // rejects — the failure mode prompts.test.ts exists to prevent.
    for (const p of TASK_PRESETS.filter(p => p.kind === 'moderate')) {
      for (const v of ['allow', 'review', 'hide']) expect(p.prompt).toContain(v);
      expect(p.prompt).not.toContain('"delete"');
      expect(p.prompt).not.toContain('"ban"');
    }
  });
});

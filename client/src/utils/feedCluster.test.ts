import { describe, it, expect } from 'vitest';
import { clusterAdjacentRuns, CLUSTER_MIN } from './feedCluster';

interface Story { id: string; site?: string | null }
const site = (s: Story) => s.site;
const key = (s: Story) => s.id;
const shape = (runs: { items: Story[]; foldable: boolean }[]) =>
  runs.map(r => ({ ids: r.items.map(i => i.id), foldable: r.foldable }));

describe('clusterAdjacentRuns', () => {
  it('folds a back-to-back run at the threshold and leaves pairs alone', () => {
    const stories = [
      { id: 'a1', site: 'verge' }, { id: 'a2', site: 'verge' },           // pair: not a pile
      { id: 'b1', site: 'ars' },
      { id: 'c1', site: 'df' }, { id: 'c2', site: 'df' }, { id: 'c3', site: 'df' }, // a pile
    ];
    const runs = clusterAdjacentRuns(stories, site, key);
    expect(shape(runs)).toEqual([
      { ids: ['a1', 'a2'], foldable: false },
      { ids: ['b1'], foldable: false },
      { ids: ['c1', 'c2', 'c3'], foldable: true },
    ]);
  });

  it('never clusters past an interruption - adjacency means adjacency', () => {
    const stories = [
      { id: 'v1', site: 'verge' }, { id: 'x', site: 'ars' }, { id: 'v2', site: 'verge' },
    ];
    expect(clusterAdjacentRuns(stories, site, key)).toHaveLength(3);
  });

  it('never clusters items without a source, even beside themselves', () => {
    const stories = [
      { id: 'n1' }, { id: 'n2' }, { id: 'n3' }, { id: 'n4' },
    ];
    const runs = clusterAdjacentRuns(stories, site, key);
    expect(runs).toHaveLength(4);
    expect(runs.every(r => !r.foldable)).toBe(true);
  });

  it('does not bridge null into a named run or vice versa', () => {
    const stories = [
      { id: 'v1', site: 'verge' }, { id: 'n1' }, { id: 'v2', site: 'verge' }, { id: 'v3', site: 'verge' },
    ];
    expect(shape(clusterAdjacentRuns(stories, site, key))).toEqual([
      { ids: ['v1'], foldable: false },
      { ids: ['n1'], foldable: false },
      { ids: ['v2', 'v3'], foldable: false },
    ]);
  });

  it('keys every run by its head article', () => {
    const stories = [{ id: 'h1', site: 's' }, { id: 'h2', site: 's' }, { id: 'h3', site: 's' }];
    const runs = clusterAdjacentRuns(stories, site, key);
    expect(runs[0].key).toBe('h1');
  });

  it('respects a caller-chosen threshold', () => {
    const stories = [{ id: 'a', site: 's' }, { id: 'b', site: 's' }];
    expect(clusterAdjacentRuns(stories, site, key, 2)[0].foldable).toBe(true);
    expect(clusterAdjacentRuns(stories, site, key, 5)[0].foldable).toBe(false);
  });

  it('maps an empty river to no runs', () => {
    expect(clusterAdjacentRuns<Story>([], site, key)).toEqual([]);
  });

  it('documents its own floor', () => {
    // The board's copy says "4 more", which reads as one story kept plus three
    // folded - so the smallest foldable pile is this many.
    expect(CLUSTER_MIN).toBe(3);
  });
});
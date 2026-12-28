import { describe, expect, it } from 'vitest';
import { dealsSwitchQuery } from '@/lib/crm-deals-switch';

describe('dealsSwitchQuery', () => {
  const board = { pipeline: 'p1', q: 'acme', owner: 'u1', filters: 'f', sort: 'amount_desc', stageId: 's1', sv: 'v1', m: '1', cols: 'name,amount' };

  it('board → table keeps the search, filters, sort, view and columns', () => {
    expect(dealsSwitchQuery(board, { pipeline: 'p1', view: 'table' })).toEqual({ ...board, view: 'table' });
  });

  it('table → board keeps them too and drops view=table and the page', () => {
    expect(dealsSwitchQuery({ ...board, view: 'table', page: '3' }, { pipeline: 'p1', view: 'board' })).toEqual(board);
  });

  it('another pipeline keeps the filters (the page ignores a stage from the old one)', () => {
    expect(dealsSwitchQuery({ ...board, view: 'table' }, { pipeline: 'p2', view: 'table' })).toEqual({ ...board, pipeline: 'p2', view: 'table' });
  });

  it('with nothing set it is just the pipeline and the view', () => {
    expect(dealsSwitchQuery({ pipeline: 'p1' }, { pipeline: 'p1', view: 'table' })).toEqual({ pipeline: 'p1', view: 'table' });
    expect(dealsSwitchQuery({ pipeline: 'p1', view: 'table', q: '' }, { pipeline: 'p1', view: 'board' })).toEqual({ pipeline: 'p1' });
  });
});

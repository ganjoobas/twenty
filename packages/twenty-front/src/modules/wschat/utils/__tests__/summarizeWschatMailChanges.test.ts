import { summarizeWschatMailChanges } from '@/wschat/utils/summarizeWschatMailChanges';

describe('summarizeWschatMailChanges', () => {
  it('should say nothing was there when no thread came back', () => {
    expect(summarizeWschatMailChanges([])).toEqual({ kind: 'nothing' });
  });

  it('should report a failure over a partial change and a success', () => {
    expect(
      summarizeWschatMailChanges([
        { messageThreadId: 'a', outcome: 'DONE', reason: null },
        {
          messageThreadId: 'b',
          outcome: 'CRM_ONLY',
          reason: 'MAILBOX_NOT_SUPPORTED',
        },
        {
          messageThreadId: 'c',
          outcome: 'FAILED',
          reason: 'MAILBOX_UNREACHABLE',
        },
      ]),
    ).toEqual({ kind: 'failed', reason: 'MAILBOX_UNREACHABLE' });
  });

  it('should report a change made only in the CRM with its reason', () => {
    expect(
      summarizeWschatMailChanges([
        { messageThreadId: 'a', outcome: 'DONE', reason: null },
        {
          messageThreadId: 'b',
          outcome: 'CRM_ONLY',
          reason: 'MESSAGE_GONE_FROM_MAILBOX',
        },
      ]),
    ).toEqual({ kind: 'crmOnly', reason: 'MESSAGE_GONE_FROM_MAILBOX' });
  });

  it('should report success when every thread is done', () => {
    expect(
      summarizeWschatMailChanges([
        { messageThreadId: 'a', outcome: 'DONE', reason: null },
      ]),
    ).toEqual({ kind: 'done' });
  });
});

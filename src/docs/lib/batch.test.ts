import { describe, expect, it } from 'bun:test';
import type { docs_v1 } from '@googleapis/docs';
import { applyUpdate } from './batch.js';

type Captured = { params?: docs_v1.Params$Resource$Documents$Batchupdate };

function fakeDocs(
  captured: Captured,
  data: docs_v1.Schema$BatchUpdateDocumentResponse,
): docs_v1.Docs {
  return {
    documents: {
      batchUpdate: async (params: docs_v1.Params$Resource$Documents$Batchupdate) => {
        captured.params = params;
        return { data };
      },
    },
  } as unknown as docs_v1.Docs;
}

describe('applyUpdate', () => {
  it('wraps exactly one request and surfaces identity and revision', async () => {
    const captured: Captured = {};
    const result = await applyUpdate(
      fakeDocs(captured, {
        documentId: 'D1',
        writeControl: { requiredRevisionId: 'rev-2' },
        replies: [{}],
      }),
      { documentId: 'D1' },
      { insertText: { endOfSegmentLocation: {}, text: 'hi' } },
    );
    expect(captured.params).toStrictEqual({
      documentId: 'D1',
      requestBody: { requests: [{ insertText: { endOfSegmentLocation: {}, text: 'hi' } }] },
    });
    expect(result.documentId).toBe('D1');
    expect(result.revisionId).toBe('rev-2');
    expect(result.reply).toEqual({});
    expect(result.suggestionResponse).toBeUndefined();
  });

  it('projects all five suggestion lists alongside the first reply', async () => {
    const outcome = {
      createdSuggestionIds: ['s2', 's1'],
      updatedSummarySuggestionIds: ['s3'],
      deletedSuggestionIds: ['s4'],
      acceptedSuggestionIds: ['s5'],
      rejectedSuggestionIds: ['s6'],
    };
    const reply = { createHeader: { headerId: 'h1' } };
    const result = await applyUpdate(
      fakeDocs({}, { replies: [reply], suggestionResponses: [outcome, {}] }),
      { documentId: 'D1' },
      { createHeader: { type: 'DEFAULT' } },
    );
    expect(result.reply).toEqual(reply);
    expect(result.suggestionResponse).toStrictEqual(outcome);
  });

  it('preserves empty outcomes and lists independently of replies', async () => {
    for (const outcome of [{}, { createdSuggestionIds: [] }]) {
      const result = await applyUpdate(
        fakeDocs({}, { suggestionResponses: [outcome] }),
        { documentId: 'D1' },
        { insertText: { endOfSegmentLocation: {}, text: 'hi' } },
      );
      expect(result.reply).toBeUndefined();
      expect(result.suggestionResponse).toEqual(outcome);
    }
  });

  it('falls back to the requested id and omits an unreported revision', async () => {
    const captured: Captured = {};
    const result = await applyUpdate(
      fakeDocs(captured, { suggestionResponses: [] }),
      { documentId: 'D9' },
      {
        deleteContentRange: { range: { startIndex: 1, endIndex: 2 } },
      },
    );
    expect(result.suggestionResponse).toBeUndefined();
    expect(result.documentId).toBe('D9');
    expect(result.revisionId).toBeUndefined();
    expect(result.reply).toBeUndefined();
  });
});

it('propagates a stale revision error without retrying', async () => {
  const stale = new Error('Revision is no longer current');
  const calls: docs_v1.Params$Resource$Documents$Batchupdate[] = [];
  const docs = {
    documents: {
      batchUpdate: async (params: docs_v1.Params$Resource$Documents$Batchupdate) => {
        calls.push(params);
        throw stale;
      },
    },
  } as unknown as docs_v1.Docs;
  const writeControl = { requiredRevisionId: 'rev-1' };
  const request = { insertText: { endOfSegmentLocation: {}, text: 'hi' } };
  await expect(applyUpdate(docs, { documentId: 'D1', writeControl }, request)).rejects.toBe(stale);
  expect(calls).toEqual([{ documentId: 'D1', requestBody: { requests: [request], writeControl } }]);
});

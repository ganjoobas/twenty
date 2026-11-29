import { In } from 'typeorm';

import {
  buildTestRepositories,
  buildTestVisibility,
  flatFieldMetadataMaps,
  findTestObject,
  MEMBER_ACCESS,
  OBJECT_IDS,
} from 'src/engine/core-modules/wschat-bridge/__tests__/wschat-visibility-test-workspace.util';
import { SearchService } from 'src/engine/core-modules/search/services/search.service';
import { PermissionsException } from 'src/engine/permissions/permissions.exception';
import { type WorkspaceRepository } from 'src/engine/twenty-orm/repository/workspace-repository';

// The hook in WorkspaceRepository.applyRowLevelPermissionPredicateForAlias (WSCHAT.md): every read and write path
// of the ORM gets the employee's rule; the rule itself is proven by the truth tables of build-wschat-visibility-rules
const CONVERSATION_RULE = '"wschatConversation"."wschatReady" IS TRUE';
const CALL_RULE = '"wschatCall"."wschatOpenToAll" IS TRUE';

const statementTexts = (statements: { text: string }[]) =>
  statements.map(({ text }) => text);

// Everything after the outer WHERE, subqueries included
const whereOf = (text: string) => text.slice(text.indexOf(' WHERE ') + 7);

describe('WSChat record visibility in the workspace repository', () => {
  describe('for a filtered employee', () => {
    it('restricts a list of conversations and binds the employee ids', async () => {
      const { repositoryFor, statements } = buildTestRepositories({
        visibility: buildTestVisibility(),
      });

      await repositoryFor('conversation').find({ take: 20 });

      expect(statements).toHaveLength(1);
      expect(statements[0].text).toContain(CONVERSATION_RULE);
      expect(statements[0].text).toContain(
        '"wschatConversation"."wschatAssigneeId" = ',
      );
      expect(statements[0].values).toEqual(
        expect.arrayContaining([
          MEMBER_ACCESS.membershipId,
          MEMBER_ACCESS.queueIds,
          MEMBER_ACCESS.groupKeys,
        ]),
      );
    });

    it('restricts counts', async () => {
      const { repositoryFor, statements } = buildTestRepositories({
        visibility: buildTestVisibility(),
      });

      await repositoryFor('call').count();

      expect(statements[0].text).toMatch(/^SELECT COUNT/);
      expect(statements[0].text).toContain(CALL_RULE);
      expect(statements[0].text).toContain(
        '= ANY("wschatCall"."wschatViewerIds")',
      );
    });

    it('does not find a hidden record by its id', async () => {
      const { repositoryFor, statements } = buildTestRepositories({
        visibility: buildTestVisibility(),
      });

      await repositoryFor('conversation').findOne({
        where: { id: 'hidden-conversation-id' },
      });

      expect(statements[0].text).toContain(CONVERSATION_RULE);
      expect(statements[0].values).toContain('hidden-conversation-id');
    });

    it.each([
      [
        'update',
        (repository: WorkspaceRepository) =>
          repository.update({ id: 'conversation-id' }, { name: 'Renamed' }),
        /^UPDATE/,
      ],
      [
        'soft delete',
        (repository: WorkspaceRepository) =>
          repository.softDelete({ id: 'conversation-id' }),
        /^UPDATE/,
      ],
      [
        'restore',
        (repository: WorkspaceRepository) =>
          repository.restore({ id: 'conversation-id' }),
        /^UPDATE/,
      ],
      [
        'destroy',
        (repository: WorkspaceRepository) =>
          repository.delete({ id: 'conversation-id' }),
        /^DELETE/,
      ],
    ])('cannot %s a hidden record by its id', async (_, write, kind) => {
      const { repositoryFor, statements } = buildTestRepositories({
        visibility: buildTestVisibility(),
      });

      await write(repositoryFor('conversation'));

      const mutation = statements.find(({ text }) => kind.test(text));

      expect(mutation?.text).toContain(CONVERSATION_RULE);
      expect(mutation?.values).toContain('conversation-id');
    });

    it('writes nothing in a batch update when the record is hidden', async () => {
      const { repositoryFor, statements } = buildTestRepositories({
        visibility: buildTestVisibility(),
      });

      await repositoryFor('conversation').updateMany([
        { criteria: 'hidden-conversation-id', partialEntity: { name: 'x' } },
      ]);

      expect(statements).toHaveLength(1);
      expect(statements[0].text).toMatch(/^SELECT/);
      expect(statements[0].text).toContain(CONVERSATION_RULE);
    });

    it('restricts the conversations of a person loaded as a relation', async () => {
      const { repositoryFor, statements } = buildTestRepositories({
        visibility: buildTestVisibility(),
        rowsByStatementPrefix: {
          'SELECT "person"': [{ person_id: 'person-id' }],
        },
      });

      await repositoryFor('person').find({
        where: { id: In(['person-id']) },
        relations: { wsChatConversations: true },
      });

      expect(statementTexts(statements)).toEqual([
        expect.not.stringContaining('wschatReady'),
        expect.stringContaining(CONVERSATION_RULE),
      ]);
    });

    it("hides a call's conversation in a join while the call keeps its own rule", async () => {
      const { repositoryFor, statements } = buildTestRepositories({
        visibility: buildTestVisibility(),
      });

      await repositoryFor('call')
        .createQueryBuilder('wschatCall')
        .leftJoinAndSelect('wschatCall.conversation', 'conversation')
        .getMany();

      const [joinPart, wherePart] = statements[0].text.split(' WHERE ');

      expect(joinPart).toContain('"conversation"."wschatReady" IS TRUE');
      expect(wherePart).toContain(CALL_RULE);
    });

    it('carries the rule into subqueries rendered after applyRowLevelPermissions (nested relation limits, group by)', async () => {
      const { repositoryFor } = buildTestRepositories({
        visibility: buildTestVisibility(),
      });

      const queryBuilder = repositoryFor('conversation').createQueryBuilder();

      await queryBuilder.applyRowLevelPermissions();

      expect(queryBuilder.getQuery()).toContain(CONVERSATION_RULE);
    });

    it('hides timeline activities of hidden conversations and calls only', async () => {
      const { repositoryFor, statements } = buildTestRepositories({
        visibility: buildTestVisibility(),
      });

      await repositoryFor('timelineActivity').find({
        where: { targetPersonId: 'person-id' },
      });

      const { text } = statements[0];

      expect(text).toContain(
        '("timelineActivity"."targetWschatConversationId" IS NULL OR EXISTS (SELECT 1 FROM',
      );
      expect(text).toContain(
        '"wschatVisibleTarget"."id" = "timelineActivity"."targetWschatConversationId" AND ("wschatVisibleTarget"."wschatReady" IS TRUE',
      );
      expect(text).toContain(
        '"timelineActivity"."targetWschatCallId" IS NULL OR EXISTS',
      );
      expect(text).not.toContain('"targetPersonId" IS NULL OR EXISTS');
    });

    it('finds nothing of the two objects without an access row, and leaves other objects alone', async () => {
      const { repositoryFor, statements } = buildTestRepositories({
        visibility: buildTestVisibility(null),
      });

      await repositoryFor('conversation').find();
      await repositoryFor('call').find();
      await repositoryFor('person').find();

      expect(whereOf(statements[2].text)).toBe('"person"."deletedAt" IS NULL');

      expect(whereOf(statements[0].text)).toBe(
        '((FALSE)) AND "wschatConversation"."deletedAt" IS NULL',
      );
      expect(whereOf(statements[1].text)).toBe(
        '((FALSE)) AND "wschatCall"."deletedAt" IS NULL',
      );
    });

    it('leaves calls unrestricted for an employee who sees everything', async () => {
      const { repositoryFor, statements } = buildTestRepositories({
        visibility: buildTestVisibility({ ...MEMBER_ACCESS, seesAll: true }),
      });

      await repositoryFor('call').find();
      await repositoryFor('timelineActivity').find();

      expect(whereOf(statements[0].text)).toBe(
        '"wschatCall"."deletedAt" IS NULL',
      );
      expect(statements[1].text).toContain(
        '"targetWschatConversationId" IS NULL OR EXISTS',
      );
      expect(statements[1].text).not.toContain(
        '"targetWschatCallId" IS NULL OR EXISTS',
      );
    });

    it('restricts global search', async () => {
      const { repositoryFor, statements } = buildTestRepositories({
        visibility: buildTestVisibility(),
      });
      const searchService = new SearchService(
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );

      await searchService.buildSearchQueryAndGetRecords({
        entityManager: repositoryFor('conversation'),
        flatObjectMetadata: findTestObject(OBJECT_IDS.conversation),
        flatFieldMetadataMaps,
        searchTerms: 'anna',
        searchTermsOr: 'anna',
        limit: 10,
        filter: {},
      });

      expect(statements[0].text).toContain(CONVERSATION_RULE);
    });
  });

  describe('writes of a filtered employee', () => {
    it.each(['conversation', 'call'] as const)(
      'refuses to create a %s and runs no insert',
      async (objectName) => {
        const { repositoryFor, statements } = buildTestRepositories({
          visibility: buildTestVisibility(),
        });

        await expect(
          repositoryFor(objectName).insert({ name: 'Made in the CRM' }),
        ).rejects.toBeInstanceOf(PermissionsException);
        expect(statements).toHaveLength(0);
      },
    );

    it('refuses an update setting a fact and runs no update', async () => {
      const { repositoryFor, statements } = buildTestRepositories({
        visibility: buildTestVisibility(),
      });

      await expect(
        repositoryFor('conversation').update(
          { id: 'conversation-id' },
          { wschatAssigneeId: MEMBER_ACCESS.membershipId },
        ),
      ).rejects.toThrow('wschatAssigneeId written by WSChat only');
      expect(statements).toHaveLength(0);
    });

    it('refuses a batch update (upsert, save, merge) setting a fact of a visible record', async () => {
      const { repositoryFor, statements } = buildTestRepositories({
        visibility: buildTestVisibility(),
        rowsByStatementPrefix: {
          'SELECT "wschatCall"': [{ wschatCall_id: 'call-id' }],
        },
      });

      await expect(
        repositoryFor('call').updateMany([
          {
            criteria: 'call-id',
            partialEntity: { wschatViewerIds: [MEMBER_ACCESS.membershipId] },
          },
        ]),
      ).rejects.toBeInstanceOf(PermissionsException);
      expect(statementTexts(statements)).not.toContainEqual(
        expect.stringMatching(/^UPDATE/),
      );
    });
  });

  describe('for everyone else', () => {
    it('lets an unfiltered principal create a conversation with its facts', async () => {
      const { repositoryFor, statements } = buildTestRepositories({
        visibility: undefined,
      });

      await repositoryFor('conversation').insert({
        name: 'From WSChat',
        wschatReady: true,
        wschatAssigneeId: 'membership-1',
      });

      expect(statements[0].text).toMatch(/^INSERT/);
    });

    it.each([
      ['an unfiltered principal (API key, admin, workflow, system)', false],
      ['a repository without permission checks', true],
    ])('adds nothing for %s', async (_, shouldBypassPermissionChecks) => {
      const { repositoryFor, statements } = buildTestRepositories({
        visibility: shouldBypassPermissionChecks
          ? buildTestVisibility(null)
          : undefined,
        shouldBypassPermissionChecks,
      });

      await repositoryFor('conversation').find();
      await repositoryFor('timelineActivity').find();

      expect(statementTexts(statements).map(whereOf)).toEqual([
        '"wschatConversation"."deletedAt" IS NULL',
        '"timelineActivity"."deletedAt" IS NULL',
      ]);
    });
  });
});

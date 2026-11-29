import { isDefined } from 'twenty-shared/utils';
import { In } from 'typeorm';

import { isUserAuthContext } from 'src/engine/core-modules/auth/guards/is-user-auth-context.guard';
import { isWschatVisibilityObject } from 'src/engine/core-modules/wschat-bridge/utils/find-wschat-visibility-objects.util';
import {
  PermissionsException,
  PermissionsExceptionCode,
} from 'src/engine/permissions/permissions.exception';
import { type WorkspaceRepository } from 'src/engine/twenty-orm/repository/workspace-repository';
import { getWorkspaceContext } from 'src/engine/twenty-orm/storage/orm-workspace-context.storage';
import { type WorkspaceTransactionScope } from 'src/engine/twenty-orm/types/workspace-transaction-scope.type';

// Shown as is: a descriptor whose id no catalog has falls back to its message, in the member's language
const HIDDEN_LINKS_MESSAGE = {
  en: 'These records cannot be merged: some of their conversations or calls are not visible to you. Ask an administrator.',
  ru: 'Объединить нельзя: у этих записей есть обращения или звонки, которые вам не видны. Попросите администратора.',
};

// Merging people moves their conversations and calls to the kept record. An employee may do it only when he sees
// all of them, and then they move without his own write refusal (they are WSChat's); undefined: upstream's repository
export const resolveWschatMergeRelatedRepository = async ({
  transactionScope,
  objectNameSingular,
  joinColumnName,
  recordIds,
}: {
  transactionScope: WorkspaceTransactionScope;
  objectNameSingular: string;
  joinColumnName: string;
  recordIds: string[];
}): Promise<WorkspaceRepository | undefined> => {
  const repository = transactionScope.getRepository(objectNameSingular);
  const { wschatRecordVisibility, objectIdByNameSingular } =
    repository.internalContext;

  if (
    !isDefined(wschatRecordVisibility) ||
    !isWschatVisibilityObject(
      wschatRecordVisibility,
      objectIdByNameSingular[objectNameSingular],
    )
  ) {
    return undefined;
  }

  const unrestrictedRepository =
    transactionScope.getRepositoryWithoutPermissionChecks(objectNameSingular);
  const findOptions = {
    where: { [joinColumnName]: In(recordIds) },
    withDeleted: true,
  };
  const [linkedCount, visibleCount] = await Promise.all([
    unrestrictedRepository.count(findOptions),
    repository.count(findOptions),
  ]);

  if (linkedCount > visibleCount) {
    const { authContext } = getWorkspaceContext();
    const message =
      isUserAuthContext(authContext) &&
      authContext.workspaceMember.locale.startsWith('ru')
        ? HIDDEN_LINKS_MESSAGE.ru
        : HIDDEN_LINKS_MESSAGE.en;

    throw new PermissionsException(
      HIDDEN_LINKS_MESSAGE.en,
      PermissionsExceptionCode.PERMISSION_DENIED,
      { userFriendlyMessage: { id: 'wschat.merge.hiddenLinks', message } },
    );
  }

  return unrestrictedRepository;
};

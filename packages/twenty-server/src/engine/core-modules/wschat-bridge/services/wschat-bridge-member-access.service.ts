import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

import { isDefined } from 'twenty-shared/utils';
import { Repository } from 'typeorm';

import {
  KeyValuePairEntity,
  KeyValuePairType,
} from 'src/engine/core-modules/key-value-pair/key-value-pair.entity';
import { UserWorkspaceEntity } from 'src/engine/core-modules/user-workspace/user-workspace.entity';
import { WSCHAT_BRIDGE_ERROR_CODES } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-error-codes.constant';
import { WSCHAT_BRIDGE_MEMBER_ACCESS_KEY } from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-member-access.constant';
import { type WschatBridgeMemberAccessValueInput } from 'src/engine/core-modules/wschat-bridge/dtos/wschat-bridge-member-access.input';
import {
  WSCHAT_MEMBER_ACCESS_ROWS_WHERE,
  WschatMemberAccessReadService,
} from 'src/engine/core-modules/wschat-bridge/services/wschat-member-access-read.service';
import { WschatBridgeWorkspaceLookupService } from 'src/engine/core-modules/wschat-bridge/services/wschat-bridge-workspace-lookup.service';
import { normalizeBridgeEmail } from 'src/engine/core-modules/wschat-bridge/utils/normalize-bridge-email.util';
import { wschatBridgeHttpException } from 'src/engine/core-modules/wschat-bridge/utils/wschat-bridge-http-exception.util';

export type WschatBridgeMemberAccessResultDTO = {
  stored: number;
  removed: number;
  unmatched: number;
};

// Replaces the whole set of a workspace in one transaction; values are never logged, only counts
@Injectable()
export class WschatBridgeMemberAccessService {
  private readonly logger = new Logger(WschatBridgeMemberAccessService.name);

  constructor(
    @InjectRepository(UserWorkspaceEntity)
    private readonly userWorkspaceRepository: Repository<UserWorkspaceEntity>,
    @InjectRepository(KeyValuePairEntity)
    private readonly keyValuePairRepository: Repository<KeyValuePairEntity>,
    private readonly workspaceLookupService: WschatBridgeWorkspaceLookupService,
    private readonly memberAccessReadService: WschatMemberAccessReadService,
  ) {}

  async replace(
    workspaceId: string,
    members: { email: string; access: WschatBridgeMemberAccessValueInput }[],
  ): Promise<WschatBridgeMemberAccessResultDTO> {
    const workspace =
      await this.workspaceLookupService.findProvisionedOrThrow(workspaceId);
    const accessByEmail = new Map<string, WschatBridgeMemberAccessValueInput>();

    for (const { email, access } of members) {
      const normalizedEmail = normalizeBridgeEmail(email);

      if (accessByEmail.has(normalizedEmail)) {
        throw wschatBridgeHttpException(
          HttpStatus.BAD_REQUEST,
          WSCHAT_BRIDGE_ERROR_CODES.INVALID_INPUT,
          'The same e-mail appears twice in the list',
        );
      }

      accessByEmail.set(normalizedEmail, access);
    }

    // Soft-deleted users load without their user row and are not current members
    const userIdByEmail = new Map(
      (
        await this.userWorkspaceRepository.find({
          where: { workspaceId: workspace.id },
          relations: { user: true },
        })
      )
        .filter(({ user }) => isDefined(user))
        .map(({ user }) => [normalizeBridgeEmail(user.email), user.id]),
    );

    const rows = [...accessByEmail].flatMap(([email, access]) => {
      const userId = userIdByEmail.get(email);

      return isDefined(userId)
        ? [
            {
              workspaceId: workspace.id,
              userId,
              applicationId: null,
              key: WSCHAT_BRIDGE_MEMBER_ACCESS_KEY,
              type: KeyValuePairType.CONFIG_VARIABLE,
              value: toStoredValue(access),
            },
          ]
        : [];
    });
    const storedUserIds = new Set(rows.map(({ userId }) => userId));

    const removedUserIds =
      await this.keyValuePairRepository.manager.transaction(async (manager) => {
        const repository = manager.getRepository(KeyValuePairEntity);
        const where = { ...WSCHAT_MEMBER_ACCESS_ROWS_WHERE, workspaceId };
        const previousRows = await repository.find({ where });

        await repository.delete(where);

        if (rows.length > 0) {
          await repository.insert(rows);
        }

        return previousRows
          .map(({ userId }) => userId)
          .filter((userId) => !isDefined(userId) || !storedUserIds.has(userId));
      });

    await this.memberAccessReadService.invalidate(workspace.id, [
      ...storedUserIds,
      ...removedUserIds.filter(isDefined),
    ]);

    const result = {
      stored: rows.length,
      removed: removedUserIds.length,
      unmatched: accessByEmail.size - rows.length,
    };

    this.logger.log(
      `Workspace ${workspace.id}: member access replaced (stored ${result.stored}, removed ${result.removed}, unmatched ${result.unmatched})`,
    );

    return result;
  }
}

// Only the contract's keys reach the row, whatever else the input object carries
const toStoredValue = ({
  membershipId,
  conversationsAllowed,
  callsAllowed,
  seesAll,
  queueIds,
  groupKeys,
  groupWhitelist,
}: WschatBridgeMemberAccessValueInput): JSON =>
  ({
    membershipId,
    conversationsAllowed,
    callsAllowed: callsAllowed ?? false,
    seesAll,
    queueIds,
    groupKeys,
    groupWhitelist,
  }) as unknown as JSON;

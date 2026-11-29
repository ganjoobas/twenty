import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

import { isDefined } from 'twenty-shared/utils';
import { IsNull, Repository } from 'typeorm';

import { InjectCacheStorage } from 'src/engine/core-modules/cache-storage/decorators/cache-storage.decorator';
import { CacheStorageService } from 'src/engine/core-modules/cache-storage/services/cache-storage.service';
import { CacheStorageNamespace } from 'src/engine/core-modules/cache-storage/types/cache-storage-namespace.enum';
import {
  KeyValuePairEntity,
  KeyValuePairType,
} from 'src/engine/core-modules/key-value-pair/key-value-pair.entity';
import {
  WSCHAT_BRIDGE_MEMBER_ACCESS_CACHE_TTL_MS,
  WSCHAT_BRIDGE_MEMBER_ACCESS_KEY,
  type WschatMemberAccess,
} from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-member-access.constant';
import { parseWschatMemberAccess } from 'src/engine/core-modules/wschat-bridge/utils/parse-wschat-member-access.util';

export type WschatMemberAccessByUserId = Record<string, WschatMemberAccess>;

export const WSCHAT_MEMBER_ACCESS_ROWS_WHERE = {
  key: WSCHAT_BRIDGE_MEMBER_ACCESS_KEY,
  type: KeyValuePairType.CONFIG_VARIABLE,
  applicationId: IsNull(),
} as const;

const buildCacheKey = (workspaceId: string) =>
  `wschat-bridge:member-access:${workspaceId}`;

// Read on every workspace context of a filtered employee, so the whole workspace map sits in the shared cache
@Injectable()
export class WschatMemberAccessReadService {
  constructor(
    @InjectRepository(KeyValuePairEntity)
    private readonly keyValuePairRepository: Repository<KeyValuePairEntity>,
    @InjectCacheStorage(CacheStorageNamespace.EngineWorkspace)
    private readonly cacheStorageService: CacheStorageService,
  ) {}

  async find(
    workspaceId: string,
    userId: string,
  ): Promise<WschatMemberAccess | null> {
    return (await this.findAll(workspaceId))[userId] ?? null;
  }

  async findAll(workspaceId: string): Promise<WschatMemberAccessByUserId> {
    const cacheKey = buildCacheKey(workspaceId);
    const cached =
      await this.cacheStorageService.get<WschatMemberAccessByUserId>(cacheKey);

    if (isDefined(cached)) {
      return cached;
    }

    const rows = await this.keyValuePairRepository.find({
      where: { ...WSCHAT_MEMBER_ACCESS_ROWS_WHERE, workspaceId },
    });
    const accessByUserId: WschatMemberAccessByUserId = {};

    for (const row of rows) {
      const access = parseWschatMemberAccess(row.value);

      if (isDefined(row.userId) && isDefined(access)) {
        accessByUserId[row.userId] = access;
      }
    }

    await this.cacheStorageService.set(
      cacheKey,
      accessByUserId,
      WSCHAT_BRIDGE_MEMBER_ACCESS_CACHE_TTL_MS,
    );

    return accessByUserId;
  }

  // After the write commits; a read that raced it is stale for one TTL at most
  async invalidate(workspaceId: string): Promise<void> {
    await this.cacheStorageService.del(buildCacheKey(workspaceId));
  }
}

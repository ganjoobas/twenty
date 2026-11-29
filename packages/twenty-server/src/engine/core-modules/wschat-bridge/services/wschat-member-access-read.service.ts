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

export const WSCHAT_MEMBER_ACCESS_ROWS_WHERE = {
  key: WSCHAT_BRIDGE_MEMBER_ACCESS_KEY,
  type: KeyValuePairType.CONFIG_VARIABLE,
  applicationId: IsNull(),
} as const;

const buildCacheKey = (workspaceId: string, userId: string) =>
  `wschat-bridge:member-access:${workspaceId}:${userId}`;

// Read on every request of a filtered employee: one small cache entry per employee, a missing row cached too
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
    const cacheKey = buildCacheKey(workspaceId, userId);
    const cached = await this.cacheStorageService.get<{
      access: WschatMemberAccess | null;
    }>(cacheKey);

    if (isDefined(cached)) {
      return cached.access;
    }

    const row = await this.keyValuePairRepository.findOne({
      where: { ...WSCHAT_MEMBER_ACCESS_ROWS_WHERE, workspaceId, userId },
    });
    const access = parseWschatMemberAccess(row?.value);

    await this.cacheStorageService.set(
      cacheKey,
      { access },
      WSCHAT_BRIDGE_MEMBER_ACCESS_CACHE_TTL_MS,
    );

    return access;
  }

  // After the write commits; a read that raced it is stale for one TTL at most
  async invalidate(workspaceId: string, userIds: string[]): Promise<void> {
    await this.cacheStorageService.mdel(
      userIds.map((userId) => buildCacheKey(workspaceId, userId)),
    );
  }
}

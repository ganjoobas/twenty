import { applyDecorators } from '@nestjs/common';

import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

import {
  WSCHAT_BRIDGE_MEMBER_ACCESS_ID_MAX_LENGTH,
  WSCHAT_BRIDGE_MEMBER_ACCESS_LIST_MAX_SIZE,
  type WschatMemberAccess,
} from 'src/engine/core-modules/wschat-bridge/constants/wschat-bridge-member-access.constant';

const IdList = () =>
  applyDecorators(
    IsArray(),
    ArrayMaxSize(WSCHAT_BRIDGE_MEMBER_ACCESS_LIST_MAX_SIZE),
    IsString({ each: true }),
    IsNotEmpty({ each: true }),
    MaxLength(WSCHAT_BRIDGE_MEMBER_ACCESS_ID_MAX_LENGTH, { each: true }),
  );

export class WschatBridgeMemberAccessValueInput implements Omit<
  WschatMemberAccess,
  'callsAllowed'
> {
  @IsString()
  @IsNotEmpty()
  @MaxLength(WSCHAT_BRIDGE_MEMBER_ACCESS_ID_MAX_LENGTH)
  membershipId: string;

  @IsBoolean()
  conversationsAllowed: boolean;

  // Older WSChat payloads do not send it: stored as false
  @IsOptional()
  @IsBoolean()
  callsAllowed?: boolean;

  @IsBoolean()
  seesAll: boolean;

  @IdList()
  queueIds: string[];

  @IdList()
  groupKeys: string[];

  // Required, null meaning no whitelist: an absent key must not silently open every group chat
  @ValidateIf((_, value) => value !== null)
  @IdList()
  groupWhitelist: string[] | null;
}

export class WschatBridgeMemberAccessEntryInput {
  @IsEmail()
  @MaxLength(255)
  email: string;

  @IsObject()
  @ValidateNested()
  @Type(() => WschatBridgeMemberAccessValueInput)
  access: WschatBridgeMemberAccessValueInput;
}

// The whole current set: members left out lose their row
export class WschatBridgeMemberAccessInput {
  @IsArray()
  @ArrayMaxSize(WSCHAT_BRIDGE_MEMBER_ACCESS_LIST_MAX_SIZE)
  @ValidateNested({ each: true })
  @Type(() => WschatBridgeMemberAccessEntryInput)
  members: WschatBridgeMemberAccessEntryInput[];
}

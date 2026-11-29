import {
  Body,
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  type PipeTransform,
  Put,
  UseFilters,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';

import { WschatBridgeMemberAccessInput } from 'src/engine/core-modules/wschat-bridge/dtos/wschat-bridge-member-access.input';
import { WschatBridgeExceptionFilter } from 'src/engine/core-modules/wschat-bridge/filters/wschat-bridge-exception.filter';
import { WschatBridgeSecretGuard } from 'src/engine/core-modules/wschat-bridge/guards/wschat-bridge-secret.guard';
import { WschatBridgeServiceUserConfiguredGuard } from 'src/engine/core-modules/wschat-bridge/guards/wschat-bridge-service-user-configured.guard';
import {
  type WschatBridgeMemberAccessResultDTO,
  WschatBridgeMemberAccessService,
} from 'src/engine/core-modules/wschat-bridge/services/wschat-bridge-member-access.service';
import { NoPermissionGuard } from 'src/engine/guards/no-permission.guard';
import { PublicEndpointGuard } from 'src/engine/guards/public-endpoint.guard';

// The body is the list itself; { "members": [...] } is accepted too
export const wrapMemberAccessList: PipeTransform = {
  transform: (value: unknown) =>
    Array.isArray(value) ? { members: value } : value,
};

@Controller('wschat-bridge/workspaces/:workspaceId/member-access')
@UseGuards(
  WschatBridgeSecretGuard,
  WschatBridgeServiceUserConfiguredGuard,
  PublicEndpointGuard,
  NoPermissionGuard,
)
@UseFilters(WschatBridgeExceptionFilter)
export class WschatBridgeMemberAccessController {
  constructor(
    private readonly memberAccessService: WschatBridgeMemberAccessService,
  ) {}

  @Put()
  @HttpCode(200)
  async replaceMemberAccess(
    @Param('workspaceId', new ParseUUIDPipe()) workspaceId: string,
    @Body(
      wrapMemberAccessList,
      new ValidationPipe({
        whitelist: true,
        expectedType: WschatBridgeMemberAccessInput,
      }),
    )
    body: WschatBridgeMemberAccessInput,
  ): Promise<WschatBridgeMemberAccessResultDTO> {
    return this.memberAccessService.replace(workspaceId, body.members);
  }
}

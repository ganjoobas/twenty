import { Field, ObjectType, registerEnumType } from '@nestjs/graphql';

import { UUIDScalarType } from 'src/engine/api/graphql/workspace-schema-builder/graphql-types/scalars';

export enum MyMailThreadChangeOutcome {
  DONE = 'DONE',
  // Changed in the CRM only; `reason` says why the mailbox was left as it is
  CRM_ONLY = 'CRM_ONLY',
  FAILED = 'FAILED',
}

// Codes rather than text: the page words them in the viewer's language
export enum MyMailThreadChangeReason {
  MAILBOX_NOT_SUPPORTED = 'MAILBOX_NOT_SUPPORTED',
  MAILBOX_TRASH_NOT_FOUND = 'MAILBOX_TRASH_NOT_FOUND',
  MAILBOX_MOVE_FAILED = 'MAILBOX_MOVE_FAILED',
  MAILBOX_UNREACHABLE = 'MAILBOX_UNREACHABLE',
  MESSAGE_GONE_FROM_MAILBOX = 'MESSAGE_GONE_FROM_MAILBOX',
  // The message is no longer at its uid (moved in the mail app, or UIDVALIDITY changed)
  MESSAGE_MOVED_IN_MAILBOX = 'MESSAGE_MOVED_IN_MAILBOX',
}

registerEnumType(MyMailThreadChangeOutcome, {
  name: 'MyMailThreadChangeOutcome',
});
registerEnumType(MyMailThreadChangeReason, {
  name: 'MyMailThreadChangeReason',
});

@ObjectType('MyMailThreadChange')
export class MyMailThreadChangeDTO {
  @Field(() => UUIDScalarType)
  messageThreadId: string;

  @Field(() => MyMailThreadChangeOutcome)
  outcome: MyMailThreadChangeOutcome;

  @Field(() => MyMailThreadChangeReason, { nullable: true })
  reason: MyMailThreadChangeReason | null;
}

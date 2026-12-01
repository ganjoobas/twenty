import { registerEnumType } from '@nestjs/graphql';

export enum MyTimelineThreadsBox {
  ALL = 'ALL',
  INBOX = 'INBOX',
  SENT = 'SENT',
}

registerEnumType(MyTimelineThreadsBox, { name: 'MyTimelineThreadsBox' });

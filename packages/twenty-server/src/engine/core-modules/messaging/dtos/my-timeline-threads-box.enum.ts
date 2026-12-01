import { registerEnumType } from '@nestjs/graphql';

export enum MyTimelineThreadsBox {
  ALL = 'ALL',
  INBOX = 'INBOX',
  SENT = 'SENT',
  // Own messages deleted from «Почта» and not yet removed by the trash cleanup
  TRASH = 'TRASH',
}

registerEnumType(MyTimelineThreadsBox, { name: 'MyTimelineThreadsBox' });

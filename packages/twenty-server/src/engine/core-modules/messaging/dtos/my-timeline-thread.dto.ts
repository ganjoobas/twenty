import { Field, Int, ObjectType } from '@nestjs/graphql';

import { UUIDScalarType } from 'src/engine/api/graphql/workspace-schema-builder/graphql-types/scalars';
import { TimelineThreadChannelDTO } from 'src/engine/core-modules/messaging/dtos/timeline-thread-channel.dto';
import { TimelineThreadParticipantDTO } from 'src/engine/core-modules/messaging/dtos/timeline-thread-participant.dto';

// A thread of the viewer's own mailboxes; every field comes from his own messages only
@ObjectType('MyTimelineThread')
export class MyTimelineThreadDTO {
  @Field(() => UUIDScalarType)
  id: string;

  @Field()
  subject: string;

  @Field()
  lastMessageBody: string;

  @Field()
  lastMessageReceivedAt: Date;

  @Field(() => String)
  lastMessageDirection: 'INCOMING' | 'OUTGOING';

  @Field()
  lastMessageIsDraft: boolean;

  @Field(() => Int)
  numberOfMessagesInThread: number;

  // The other side of the last message: its sender when incoming, its first recipient when outgoing
  @Field(() => TimelineThreadParticipantDTO, { nullable: true })
  counterpart: TimelineThreadParticipantDTO | null;

  // Other people on the last message, the counterpart included
  @Field(() => Int)
  counterpartCount: number;

  // Every address on the last message is one of the viewer's own
  @Field()
  isToSelf: boolean;

  @Field(() => TimelineThreadChannelDTO, { nullable: true })
  channel: TimelineThreadChannelDTO | null;
}

@ObjectType('MyTimelineThreadsWithTotal')
export class MyTimelineThreadsWithTotalDTO {
  @Field(() => Int)
  totalNumberOfThreads: number;

  @Field(() => [MyTimelineThreadDTO])
  timelineThreads: MyTimelineThreadDTO[];
}

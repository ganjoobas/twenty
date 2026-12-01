import { Field, Int, ObjectType } from '@nestjs/graphql';

@ObjectType('MyMailTrash')
export class MyMailTrashDTO {
  // The trash labels field exists and one own mailbox is IMAP
  @Field()
  canDeleteInMailbox: boolean;

  // After this many days the workspace trash cleanup destroys what is deleted
  @Field(() => Int)
  retentionDays: number;
}

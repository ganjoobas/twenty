import { Field, ObjectType } from '@nestjs/graphql';

import { MyMailCategory } from 'src/engine/core-modules/messaging/dtos/my-mail-category.enum';

@ObjectType('MyMailLabels')
export class MyMailLabelsDTO {
  // Empty, or PRIMARY first followed by the other categories the viewer's mail actually has
  @Field(() => [MyMailCategory])
  categories: MyMailCategory[];

  // Folders of the viewer's mailboxes other than Gmail that hold incoming mail
  @Field(() => [String])
  folderNames: string[];
}

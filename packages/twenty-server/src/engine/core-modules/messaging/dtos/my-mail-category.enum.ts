import { registerEnumType } from '@nestjs/graphql';

// Gmail's own inbox tabs; one message can be in several (a «Несортированные» thread can also be in «Оповещения»)
export enum MyMailCategory {
  PRIMARY = 'primary',
  PROMOTIONS = 'promotions',
  SOCIAL = 'social',
  UPDATES = 'updates',
  FORUMS = 'forums',
}

registerEnumType(MyMailCategory, { name: 'MyMailCategory' });

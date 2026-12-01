import { Field, ObjectType } from '@nestjs/graphql';

@ObjectType('MyMailTranslatorLanguage')
export class MyMailTranslatorLanguageDTO {
  @Field()
  code: string;

  @Field()
  name: string;
}

@ObjectType('MyMailTranslator')
export class MyMailTranslatorDTO {
  @Field()
  enabled: boolean;

  @Field(() => String, { nullable: true })
  reason: string | null;

  @Field(() => String, { nullable: true })
  viewerLanguage: string | null;

  @Field(() => [String])
  suggestedLanguages: string[];

  @Field(() => [MyMailTranslatorLanguageDTO])
  languages: MyMailTranslatorLanguageDTO[];
}

@ObjectType('MyMailTranslation')
export class MyMailTranslationDTO {
  // Language of the original, as WSChat recognised it
  @Field(() => String, { nullable: true })
  language: string | null;

  @Field()
  to: string;

  // null when already in `to` (or no subject): the page shows the original
  @Field(() => String, { nullable: true })
  text: string | null;

  @Field(() => String, { nullable: true })
  subject: string | null;

  // Only the beginning, up to MY_MAIL_TRANSLATION_INPUT_MAX_LENGTH, was translated
  @Field()
  truncated: boolean;

  // Already in `to`: nothing to show but the original
  @Field()
  same: boolean;
}

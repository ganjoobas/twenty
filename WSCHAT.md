# Twenty, WSChat fork

This repository is upstream [Twenty](https://github.com/twentyhq/twenty) at tag
`twenty/v2.62.0`, plus a few additions used by WSChat:

- `packages/twenty-server/src/engine/core-modules/wschat-bridge/`: a small
  server module that issues one-time login links for workspace members to a
  trusted WSChat server (see its `README.md`). It is off unless
  `WSCHAT_BRIDGE_SECRET` is set. Registered in `core-engine.module.ts`; its
  config variable is declared in `twenty-config/config-variables.ts`.
  It also lets WSChat create a workspace for a client company and keep its
  members in sync, with no sign-up, invitations or onboarding screens. For
  that, `auth.module.ts` exports `SignInUpService` (one added line).
  People and sign-in settings of bridge workspaces are owned by WSChat: a
  service user (`WSCHAT_BRIDGE_SERVICE_USER_EMAIL`) holds the Admin role,
  company admins get a restricted role, and `/enforce` repairs drift.
  API keys are issued only through the bridge, with a records-only role.
  The bridge also adds WSChat's fields and objects (conversations, calls) to
  each workspace and issues WSChat its own records-API key.
  Closed lists are SELECT fields for workflow filters; outcome, task-type and
  source (which number or website the client wrote to) options are kept per company through `PUT …/dictionaries`.
  External assistants (MCP, OAuth, `authorizeApp`) are closed unless WSChat
  allows them for the workspace; the module binds its own middleware and a
  global guard for that, no upstream file is edited (README, "External
  assistants").
  New workspaces get a starter layout once: translated labels of the shipped
  task status and opportunity stage lists (as workspace overrides, only while
  they read as shipped) and four views (tasks by type, open conversations,
  conversations by outcome, missed calls), all through upstream's metadata
  services (README, "Starter layout"). Version 2 renames and sets the columns
  of the main conversation and call views while untouched, and appends WSChat
  columns to the main people and company views.
  A new workspace's AI chat starts on the Smart mode, set once at creation and
  never by `/enforce` (README, "AI through WSChat").
- Record visibility (bridge README, "Record visibility"): an ordinary employee
  sees in conversations and calls exactly what WSChat shows him and cannot
  write them, with our own rule; upstream's enterprise row-level permissions
  are not used. Upstream edits, all in AGPL files:
  - `twenty-orm/repository/workspace-repository.ts`: one call to the bridge's
    `buildWschatRecordVisibilityCondition` per alias in
    `applyRowLevelPermissionPredicateForAlias` (reads, writes, joins); one call
    to `assertWschatWriteIsAllowed` in `validateWriteIsPermitted` (the two
    objects are read-only for an employee); `assertWschatLinkTargetsAreVisible`
    in `performInsert` and `validateRLSPredicatesForUpdatedRecords` (no row
    filed under a hidden record);
  - `twenty-orm/workspace-orm.manager.ts` resolves the employee's visibility
    (`WschatRecordVisibilityService`, imported by `twenty-orm.module.ts`);
    `storage/orm-workspace-context.storage.ts`,
    `interfaces/workspace-internal-context.interface.ts` (one optional field
    each) and `datasource/workspace-data-source.service.ts` (one line) carry it
    to the repository; `__tests__/workspace-orm.manager.spec.ts` provides it;
  - `subscriptions/object-record-event/object-record-event-publisher.ts`
    (realtime events through `WschatRecordEventVisibilityService`, before
    upstream's own filter, which now gets its `events` argument) and
    `subscriptions.module.ts` (imports its module);
  - `api/common/common-query-runners/common-merge-many-query-runner.service.ts`,
    `mergeRelatedRecordsIntoPriorityRecord`: the repository for related records
    comes from `resolveWschatMergeRelatedRepository` (refuses a merge stranding
    hidden conversations or calls);
  - `core-modules/related-person-ids/services/related-person-ids.service.ts`:
    a hidden conversation or call has no related people (record timelines).
- `auth/constants/max-workspaces-without-organization-key.constant.ts`: the
  number of workspaces allowed without an enterprise key is raised from 5 to
  10000, because every WSChat client company gets its own workspace.
- `metadata-modules/ai/ai-models/utils/build-ai-telemetry.util.ts`: every AI
  call also sends `X-WSChat-*` headers naming the feature and workspace, so the
  WSChat AI endpoint can meter and bill each company.
- `metadata-modules/ai/ai-models/services/sdk-provider-factory.service.ts`:
  openai-compatible providers ask for token usage on streamed responses.
- `metadata-modules/ai/ai-chat/constants/ai-chat-tool-names-to-preload.const.ts`:
  the AI chat preloads the bridge's `add_wschat_step` tool (one added line), so
  the model sees how to build workflows acting in WSChat without loops (bridge
  README, "AI chat: WSChat steps").
- WSChat's token stays out of workflow steps; the workflow HTTP step adds it
  at run time to calls of the workspace's own WSChat endpoint and lets such a
  call follow no redirect (bridge README, "WSChat token"):
  `http-request.workflow-action.ts` (`postprocessInput`,
  `buildToolExecutionContext`) and its module (imports the bridge's
  `WschatBridgeActionsTargetModule`); `tool-backed.workflow-action.ts` passes
  the resolved input to `buildToolExecutionContext`; `maxRedirects` added to
  `tool-execution-context.type.ts`, `http-egress-request.type.ts` (limits),
  `http-tool.ts` and `execute-http-egress-request.util.ts`. Specs:
  `http-request.workflow-action.spec.ts`, `execute-http-egress-request.util.spec.ts`.
- Workflow repeat limit (bridge README, "Workflow repeats"): a workflow that
  keeps starting itself stops after N repeats, N set in the record trigger
  (10 by default). Upstream edits:
  - `twenty-shared/src/workflow`: `wschatRepeatLimit` in
    `schemas/database-event-trigger-schema.ts` (its description is what the AI
    chat knows), `wschatRepeat` in `schemas/workflow-run-state-schema.ts`;
  - `twenty-server/src/modules/workflow`: the listener
    `workflow-database-event-trigger.listener.ts` (one line),
    `workflow-trigger.job.ts` (the check), `core-workflow-runner.service.ts` and
    `workflow-run.workspace-service.ts` (store it, name of the run),
    `workflow-executor.workspace-service.ts` (wraps `executeStep`), two types;
  - `twenty-front/src/modules/workflow`: `WorkflowEditTriggerDatabaseEventForm.tsx`
    (our input), `WorkflowRunVisualizer.tsx` and `WorkflowRunDiagramCanvas.tsx`
    (the status tag), `object-core/workflows/components/CoreWorkflowRecentFailedRuns.tsx`
    (the reason in the viewer's language); front catalogs: 5 strings, context `wschat.workflow`.
- `twenty-front`: links in LINKS fields (`LinksFieldDisplay.tsx`) and the
  cell's "open link" button (`useGetSecondaryFieldButton.ts`) are handed to
  the page embedding the CRM instead of opening a new tab, see below
  (`ui/field/display/utils/postLinkToEmbeddingHost.ts`).
- `twenty-front`: features that make no sense inside the WSChat frame are
  hidden, switched in one place, `modules/wschat/constants/WschatHiddenFeatures.ts`:
  - two-factor authentication: the profile section is not shown and
    `/settings/profile/two-factor-authentication/*` goes back to the profile
    (`SettingsProfile.tsx`, `SettingsRoutes.tsx`). People sign in only through
    WSChat, which has its own second factor. The server side is untouched: the
    code step at sign-in still works for anyone who has 2FA on, and the bridge
    resets it;
  - AI usage: the Usage tab of AI settings is filtered out (`SettingsAI.tsx`;
    `#usage` falls back to the first tab) and the per-user usage page goes back
    to AI settings (`SettingsRoutes.tsx`). It is a paid upstream feature; WSChat
    meters AI itself;
  - Logout: the settings menu item (`useSettingsNavigationItems.tsx`) and
    "Log out" in the workspace menu (`MultiWorkspaceDropdownDefaultComponents.tsx`).
    Leaving is done in WSChat; the CRM sign-in screen is not used. Sign-outs
    the app performs itself (after deleting the account, ending impersonation,
    on the sign-in and plan screens) are kept;
  - Create Workspace in the workspace menu: workspaces are created only by
    WSChat through the bridge. With Log out also gone that "⋯" menu would be
    empty, so its button is not shown either
    (`MultiWorkspaceDropdownDefaultComponents.tsx`);
  - Delete account in the profile (`SettingsProfile.tsx`; the server mutation
    is untouched): people are managed by WSChat, self-deletion would drop the
    person from every company's CRM and the next sync would recreate them.
  - Invite user in the workspace menu (`MultiWorkspaceDropdownDefaultComponents.tsx`):
    people are invited only by WSChat; the item only led back to the profile.
  - the workspace switcher in the workspace menu (`MultiWorkspaceDropdownDefaultComponents.tsx`,
    flag `workspaceSwitcher`): the company is picked in WSChat, and switching
    inside its frame would show another company's CRM there;
  - the workspace sign-in screen (`SignInUp.tsx`, flag `signInScreen`): it
    offers no way in here, so a signed-out visitor goes to WSChat instead
    (`modules/wschat/hooks/useWschatEnterThroughHost.ts`). In the WSChat frame
    the frame itself reloads on `<embedding page>/workspace/crm/enter?frame=1`
    (origin as `postLinkToEmbeddingHost` reads it, now exported as
    `getEmbeddingHostOrigin`); a standalone tab goes to
    `https://<FRONTEND_URL host>/workspace/crm/enter`, FRONTEND_URL being
    WSChat's own address in this setup, with `return=<path>` only for an
    assistant's consent page (`/authorize?…`, at most 2048 characters). WSChat
    turns it into the login link's `returnToPath`. Only the plain screen of a
    workspace (step Init, no invitation) is replaced; the 2FA steps after a
    login link, `/verify` and the other pages are not. One trip per tab every
    2 minutes (`sessionStorage`), so a refusal on the WSChat side shows the
    plain screen instead of a loop.
- `twenty-front`, AI chat: while a chat has no message yet (not a direct
  message), one tertiary line under the composer says that AI answers are paid
  from the company's AI balance and where WSChat shows the spending
  (`modules/wschat/components/WschatAiChatSpendingHint.tsx`;
  `ai-chat/composer/components/AiChatEditorSection.tsx`: one import, one line).
  Front `ru-RU.po`, `en.po` and both compiled catalogs: its one string added
  (context `wschat.ai`).
- `twenty-front`: the MCP tab of AI settings and the MCP card of its overview
  are shown only where the server lets assistants in (`SettingsAI.tsx`,
  `modules/wschat/hooks/useWschatAssistantsAllowed.ts`: one request to
  `/.well-known/oauth-protected-resource/mcp`, `404` when not allowed).
- `twenty-front`, Salesfarce theme: upstream keeps it for one reload
  (`sessionStorage`); here the choice is also pinned in `localStorage`
  (`modules/wschat/utils/wschatSalesfarcePin.ts`), read by
  `salesfarceIsActiveState.ts`, set by `salesfarceEnter.ts` and cleared by
  `useColorScheme.ts` once Light, Dark or System is saved (that still reloads
  out of the theme). Without storage the theme just is not pinned. The
  "Enterprise only" badge is not shown (`SettingsAppearanceOption.tsx`).
- The service user is never offered as a person to pick (assignee, owner,
  account owner, "@" mentions, member filters, the members page); records it
  already authored keep "WSChat". Three server edits, the address read from
  `WSCHAT_BRIDGE_SERVICE_USER_EMAIL`
  (`wschat-bridge/utils/exclude-wschat-service-member.util.ts`):
  `search/services/search.service.ts` (record pickers and mentions go through
  `search`, which runs no query hooks), `user/user.resolver.ts`
  (`workspaceMembers` of the current user, the local member list of the front)
  and the module's own `workspaceMember.findMany` pre-query hook, for people in
  the app only: WSChat reads the full list with its records key.
- `twenty-front`, Russian: boolean values read «Да»/«Нет» instead of
  «Истина»/«Ложь» (`locales/ru-RU.po`, `True`, `False`, `True or false`, and the
  compiled `locales/generated/ru-RU.ts`; the image recompiles from the `.po`).
  An upstream catalog update brings them back: `wschatRussianBooleanLabels.test.tsx`
  fails then.
- Russian wording, front and server `ru-RU.po` (translations only, plus the
  compiled `locales/generated/ru-RU.ts` of each): phrases with a field or object
  name put in read right for any name (`Создать: Задача`, `Не выбрано`,
  `Ничего не найдено`, command menu items), and true/false read «Да»/«Нет»
  (`Count true`, `Probability of true`, field type `True/False`). Workflow forms
  translate their boolean options (`FormBooleanFieldInput.tsx`, `t` around
  `True`/`False`); the confirm button of permanent deletion reuses the title's
  phrase instead of gluing `Permanently Destroy` and the name
  (`DestroyRecordsCommand.tsx`). `wschatRussianCatalogFixes.test.ts` lists every changed
  string and fails when a catalog update brings the shipped text back.
- Icon `IconWschat` (WSChat's favicon, own colours on both themes) for our
  fields: `twenty-ui` `IconsProvider.tsx` takes `extraIcons` added to the
  registry, `App.tsx` passes `modules/wschat/constants/WschatIcons.ts`.
- «Почта» (bridge README, "Mail"): a page `/mail` with the viewer's own mail,
  incoming and sent, opened from a workspace menu item the bridge adds
  (starter layout version 9). New code: `core-modules/messaging/my-timeline-threads.*`,
  `services/my-timeline-threads.service.ts`, `utils/build-my-timeline-threads.util.ts`,
  `dtos/my-timeline-thread*.ts` (query `getMyTimelineThreads`) and front
  `modules/wschat` (`WschatMail*` components, hooks, a hand-written GraphQL
  document, as the generated schema does not know the query). Upstream edits:
  - `twenty-shared/src/types/AppPath.ts`: `Mail = '/mail'`;
  - `twenty-front/.../app/routing/utils/createWorkspaceRouteObjects.tsx`: the lazy route;
    `app/hooks/__tests__/usePageChangeEffectNavigateLocation.test.ts`: the cases
    for `/mail` its exhaustiveness check requires (same as `/agents`);
  - `twenty-server/.../messaging/timeline-messaging.module.ts`: registers the resolver and service;
  - `twenty-config/config-variables.ts` and
    `message-import-manager/drivers/imap/services/imap-sync.service.ts`:
    `MESSAGING_IMAP_IMPORT_SINCE_DAYS`, the first IMAP import limited to the
    last N days (0: whole history); after it the cursor jumps to the folder's
    highest UID (`imap-get-message-list.service.ts` passes it on,
    `utils/create-sync-cursor.util.ts` takes it as a floor; unchanged at 0);
    spec `services/__tests__/imap-sync.service.spec.ts`;
  - front `locales/ru-RU.po`, `locales/en.po` and the compiled
    `locales/generated/ru-RU.ts`, `generated/en.ts`: only the page's new strings
    added (guarded by `wschatRussianCatalogFixes.test.ts`).
  - `modules/messaging/common/services/message-channel-sync-status.service.ts`:
    `markAsMessageSyncCompleted` queues our after-sync mailbox jobs (Gmail
    categories, trash mirror) through `enqueue-wschat-mail-categories.util.ts`;
    never throws, so the mail sync cannot fail because of it;
  - `modules/messaging/messaging.module.ts`: imports `WschatMailCategoriesModule`;
  - `message-import-manager/drivers/imap/services/imap-get-message-list.service.ts`:
    on Gmail only "All Mail" is read when that is safe
    (`utils/keep-gmail-all-mail-folder.util.ts`), and a fetch that could read no
    folder is a temporary failure, not an empty mailbox
    (`utils/assert-some-imap-folder-was-read.util.ts`);
  - `command-menu-item/engine-command/record/components/DeleteRecordsCommand.tsx`:
    «Удалить» on a `messageThread` opens «Почта»'s question instead of
    soft-deleting the thread shared by every mailbox (bridge README, "Mail");
  - `modules/messaging/message-cleaner/services/messaging-message-cleaner.service.ts`:
    the orphan check counts links in the CRM trash and the removal of a
    mailbox takes them too (`withDeleted` in `findReferencedMessageIds` and
    `deleteMessageChannelMessageAssociationsByChannelId`), so a message deleted
    from «Почта» stays restorable until the trash cleanup and leaves with its
    mailbox;
  - `modules/messaging/blocklist-manager/jobs/messaging-blocklist-item-delete-messages.job.ts`:
    a blocked sender's links in the CRM trash are removed too (`withDeleted`);
  - `twenty-server/.../messaging/timeline-messaging.module.ts` also imports
    `MessagingIMAPDriverModule` for the mailbox side of «Почта» deletion;
  - a message deleted in the mail app goes to «Корзина» by itself (bridge
    README, "Deleted in the mail app"): new `modules/messaging/wschat-mail-trash-mirror`,
    queued from our `enqueue-wschat-mail-categories.util.ts` and imported by our
    `WschatMailCategoriesModule`; no further upstream edit;
  - the translator (bridge README, "Mail translator"): WSChat translates over
    HTTP; new code in `core-modules/messaging` (`my-mail-translator.resolver.ts`,
    `services/my-mail-translation.service.ts`, `services/wschat-translator-client.service.ts`,
    `utils/*translation*`, `utils/find-own-message.util.ts`) and front
    `modules/wschat` (`WschatMailTranslate*`, states and utils of the translator). Upstream edits:
    `timeline-messaging.module.ts` registers the resolver and two services;
    `activities/emails/components/EmailThreadMessage.tsx` renders our
    `WschatMailTranslate` (which draws `EmailThreadMessageBody` itself) in place of
    the open message's body (one import swapped, one line);
    `activities/emails/components/EmailComposerFields.tsx` adds
    `WschatMailTranslateBar` over the body field (two imports, the element) and
    an optional prop `wschatReplyContext` it passes on (two lines);
    `page-layout/widgets/email-thread/components/EmailThreadComposer.tsx` passes
    `{ threadId, draftKey }` as `wschatReplyContext` (`useTargetRecord`: one
    import, two lines), so the bar knows a reply, its thread's language and
    its draft; `activities/emails/types/EmailComposerDraft.ts`: optional
    `wschatMailOriginal` (one import, one line), the own text kept inside the
    reply draft so it lives and goes exactly with it;
    `activities/emails/components/__tests__/EmailThreadMessage.test.tsx` mocks
    that component (it needs the server); front `ru-RU.po`, `en.po` and both
    compiled catalogs: only its 16 strings added;
- `.github/workflows/wschat-check.yml`: typecheck, unit tests and lint for the
  bridge module and the front changes on every push to a `wschat/**` branch
  (the image build itself does not typecheck).
- `.github/workflows/wschat-build-image.yml`: builds the official
  `packages/twenty-docker/twenty/Dockerfile` (target `twenty`, `linux/amd64`)
  when a `wschat-v*` tag is pushed, and attaches the gzipped `docker save`
  archive and its SHA-256 to the GitHub Release of that tag.

Everything else is unchanged upstream code. Licence: AGPL-3.0, as upstream; this
fork's source is published here in accordance with it. Upstream files under the
Twenty enterprise licence are untouched.

## Embedding host messages

When the CRM runs in an iframe, a plain click on a link whose origin is the
parent page's origin sends, CRM to host, `{ type: 'wschat:open-link', url: string }`
via `postMessage` to that origin only, and does not navigate. The parent origin
comes from `location.ancestorOrigins[0]` (Firefox: `document.referrer`); it is
trusted because `frame-ancestors` admits only the workspace's
`allowedEmbeddingOrigins`. Standalone tabs, other origins and modifier or middle
clicks behave as upstream. WSChat listens for the message and opens the dialog.

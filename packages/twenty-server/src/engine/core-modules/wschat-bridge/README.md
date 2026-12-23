# WSChat bridge

Server-to-server endpoints that let WSChat act as the only way into this CRM.
Not part of upstream Twenty.

## Switch

`WSCHAT_BRIDGE_SECRET` (env only). Empty or shorter than 32 characters: the
bridge is off and every route answers `404` exactly like an unknown route.

Every request must carry `X-WSChat-Bridge-Secret: <secret>`. It is compared in
constant time (SHA-256 of both sides, then `timingSafeEqual`). Wrong or missing:
`401` with a generic body. The secret and the header are never logged.

## `POST /wschat-bridge/login-link`

```json
{
  "workspaceId": "<uuid>",
  "email": "<member e-mail, as stored in Twenty>",
  "returnToPath": "/objects/people",
  "locale": "ru-RU",
  "colorScheme": "Dark"
}
```

`returnToPath`, `locale`, `colorScheme` are optional.

Response `200`:

```json
{ "url": "https://<workspace host>/verify?loginToken=...", "expiresAt": "<ISO 8601>" }
```

Redirect the member's browser to `url`. The token is single-use and lives
`LOGIN_TOKEN_EXPIRES_IN` (15 minutes by default). It is a regular
`password`-provider login token, so the resulting session is an ordinary one
(no impersonation banner). The URL is built with `WorkspaceDomainsService`, so
custom domains and subdomains are honoured.

| Status | When |
| --- | --- |
| 400 | Body invalid (`workspaceId` not a UUID, bad e-mail, `returnToPath` not a single-slash relative path, unknown `locale` / `colorScheme`) |
| 401 | Secret header missing or wrong |
| 404 | Bridge off, or workspace / user / membership not found, or workspace still being created (one generic message) |
| 409 | `IS_EMAIL_VERIFICATION_REQUIRED` is on and the user's e-mail is not verified (the token exchange would reject it) |

Suspended or inactive workspaces still get a link: Twenty's own token exchange
accepts them and its front-end shows the suspended screen. If the workspace
enforces 2FA, the member goes through Twenty's 2FA step after the redirect.

### `locale` and `colorScheme`

When present they are saved on the member before the token is issued, so the
app opens already in that language and theme. The writes are the same as the
`updateWorkspaceMemberSettings` mutation: `workspaceMember.locale` /
`workspaceMember.colorScheme` in the workspace schema, plus
`core.userWorkspace.locale` for the locale. `core.user.locale` is not touched
(the mutation does not touch it either).

- `locale`: a key of `APP_LOCALES` from `twenty-shared/translations`, e.g. `en`,
  `ru-RU`, `uk-UA`, `uz-UZ`, `zh-CN`.
- `colorScheme`: `Light`, `Dark` or `System`.

Unknown values are rejected with `400` listing the allowed values. If saving
fails for any other reason, a warning is logged and the link is still issued:
the member just keeps their previous language or theme.

## Workspaces and members

Endpoints under `/wschat-bridge/workspaces` let WSChat run a CRM workspace for
each client company with no Twenty sign-up, invitation e-mail, password or
onboarding screen. Same secret header, same `404` when the bridge is off. They
need no Twenty session: each step calls the upstream service method directly,
with Twenty's system auth context where a method checks permissions.

Every error body has a stable `code`:

```json
{ "statusCode": 409, "error": "Conflict", "message": "...", "code": "SUBDOMAIN_TAKEN" }
```

Body validation errors are `400` with `code: "INVALID_INPUT"` and `message` as
an array (Nest's usual shape). Guard answers (`401`, the bridge-off `404`) keep
their plain shape, without `code`.

Shared fields: `locale` is a key of `APP_LOCALES` (see above), `colorScheme` is
`Light`/`Dark`/`System`, `firstName` is non-blank, `firstName`/`lastName` are at
most `WORKSPACE_MEMBER_NAME_MAX_LENGTH` characters. E-mails are trimmed and
lowercased. A member object in responses:

```json
{ "email": "a@b.c", "firstName": "A", "lastName": "B", "role": "admin", "isDisabled": false }
```

`role` is `admin` or `member` for the standard roles (matched by universal
identifier, not by label), the label of a custom role, or `null` if none.

### People are owned by WSChat

Members are defined in WSChat only; a CRM admin cannot add, invite or remove
people or loosen sign-in.

- **Service user.** `WSCHAT_BRIDGE_SERVICE_USER_EMAIL` (env only) names one
  `core.user` (first name `WSChat`, no password, e-mail verified, never a
  server admin) shared by all bridge workspaces. It creates each workspace and
  is the only holder of the standard Admin role there. It is never listed by
  `GET`, refused by `PUT`/`DELETE …/members` and by the login link
  (`409 SERVICE_USER`). When the variable is empty every workspace endpoint
  answers `503 SERVICE_USER_NOT_CONFIGURED`; the login link keeps working.
  In the app it is never offered as a person to pick: record pickers and
  mentions (`search`), the front's member list (`currentUser.workspaceMembers`)
  and `workspaceMember` findMany for people (`query-hooks/`, filters, members
  page) leave it out by `userEmail`; API keys still see it. Records it
  authored keep "WSChat" (actor name, not a lookup).
- **Company-admin role.** Bridge role `admin` is a custom role with the fixed
  universal identifier `fa1f5cda-89e7-4647-9ab5-210407f4aa5b`, label
  `Company admin` unless `adminRoleLabel` (≤ 50 characters) is given. Same
  record and tool access as Admin (read/create/update/soft-delete/destroy all
  records, all tools, all agent chat channels), assignable to users only, and
  exactly these settings flags: `DATA_MODEL`, `WORKFLOWS`, `LAYOUTS`,
  `AI_SETTINGS`. No members, security, workspace, roles or API key settings.
  Members read back as `admin` both on this role and on the standard Admin
  (until `enforce` converts them).
- **API role.** Bridge-issued API keys hold a custom role with the fixed
  universal identifier `a2b125d5-8aeb-4272-b482-e27d70e9b3c4`, label `API`:
  read, create/update and soft-delete all records, no destroy, no tools, no
  agent chat channels, no settings flags at all, assignable to API keys only.
  Upstream key creation needs the `ROLES` flag, which no human has here, so
  keys exist only through the endpoints below.
- **Owned settings**, applied at creation and by `enforce` through
  `updateWorkspaceById`: password, public invite link, Google and Microsoft
  sign-in, impersonation and enforced 2FA off; `email` removed from
  `editableProfileFields` (other entries kept; WSChat identifies people by
  e-mail); `workspaceDiscoverability = HIDDEN` (never listed in the
  root-domain picker); `defaultRoleId` = the standard Member role. Iframe
  camera/microphone grants (`iframeMediaPermissions`) are only reported:
  upstream has no service method that clears them.

### `POST /wschat-bridge/workspaces` → `201`

```json
{
  "displayName": "Taxi 555",
  "subdomain": "taxi555",
  "admin": { "email": "boss@taxi555.kg", "firstName": "Aibek", "lastName": "", "locale": "ru-RU", "colorScheme": "Light" },
  "adminRoleLabel": "Администратор компании",
  "locale": "ru",
  "allowedEmbeddingOrigins": ["https://wschat.org"]
}
```

Response: `{ "workspaceId": "<uuid>", "subdomain": "taxi555", "url": "https://taxi555.<base>/", "dataModelReady": true }`.

Order of work:

1. Refusals first, before any write: the admin is not the service user,
   `IS_MULTIWORKSPACE_ENABLED` (a first workspace on an empty instance is
   always allowed, as upstream), subdomain format (lowercase `a-z0-9-`, at most
   30 characters, not starting with `api-`), reserved names
   (`RESERVED_SUBDOMAINS`, `DEFAULT_SUBDOMAIN`, `ADDITIONAL_RESERVED_SUBDOMAINS`),
   subdomain already used (soft-deleted workspaces included), embedding origins
   (syntax, at most 20).
2. The service user is found or created.
3. `SignInUpService.signUpOnNewWorkspace` creates the workspace row, its custom
   application and the service user's membership in one transaction, and
   applies the upstream workspace-count limit (`WORKSPACE_LIMIT_REACHED`). The
   only upstream rule skipped is `IS_WORKSPACE_CREATION_LIMITED_TO_SERVER_ADMINS`.
   Nobody gets server-admin flags.
4. `WorkspaceService.activateWorkspace` builds the schema, standard objects,
   views and roles; the service user becomes the workspace's Admin. Status is
   `ACTIVE` (with billing on, a `CREATED` workspace is reactivated, otherwise
   the onboarding cleaner would delete it after 7 days).
5. Owned settings, the AI chat mode "Smart" (see "AI through WSChat"),
   embedding origins, the service user's onboarding cleared, company-admin
   role created.
6. The `admin` person is added exactly like `PUT …/members` with role `admin`:
   user reused or created, company-admin role, name/locale/theme, e-mail
   verified, onboarding cleared. They land straight in the app via a login
   link (the login-token exchange looks neither at `isPasswordAuthEnabled` nor
   at `AUTH_PASSWORD_ENABLED`).
   Then upstream's sample records that `activateWorkspace` inserts (5
   companies, 5 people, 6 opportunities; `prefillCreatedWorkspaceRecords`) are
   deleted for good by their fixed upstream ids, with plain SQL in one
   transaction (no trash, no events). A failure there is only logged. Its two
   sample workflows ("Quick Lead", "Create company when adding a new person")
   are kept but switched off at once, through
   `CoreWorkflowLifecycleWorkspaceService.deactivateCoreWorkflowVersion`, the
   service behind the Deactivate button: upstream ships them ACTIVE, and the
   second one runs on every person WSChat writes (see "Starter layout",
   version 3). The "My First Dashboard" dashboard is kept.
7. Last, and outside the rollback below: the WSChat data model (see "WSChat
   data model", labels in `locale`). If it cannot be finished (above all a
   busy schema, see `SCHEMA_BUSY`), the workspace is kept and the response
   says `"dataModelReady": false`; the caller then repeats `enforce` until it
   reports `"dataModelReady": true`.
8. Only when the data model is ready: the starter layout (see "Starter
   layout", names in `locale`). It never fails the call; what it could not
   do is repeated by `enforce`.

Guarantee: if any of steps 3–6 fails, the workspace is
hard-deleted (the admin panel's deletion path) so it does not keep the
subdomain, and the call answers with the original refusal code or
`WORKSPACE_CREATION_FAILED`. If that deletion fails too, the answer is `500
WORKSPACE_CREATION_FAILED` naming the workspace id, which then needs manual
removal. Side effect of the clean-up: upstream soft-deletes the `core.user` of
every member with no other workspace, the service user included when it was
its first workspace; the next call creates a fresh row for the same e-mail.

### `GET /wschat-bridge/workspaces/:workspaceId` → `200`

```json
{ "workspaceId": "...", "displayName": "...", "subdomain": "...", "url": "...", "activationStatus": "ACTIVE", "assistantsEnabled": false, "members": [ ... ] }
```

`assistantsEnabled`: whether external assistants may connect (see "External
assistants").

`404 WORKSPACE_NOT_FOUND` for an unknown or soft-deleted workspace. A workspace
still being created is returned with no members.

### `PATCH /wschat-bridge/workspaces/:workspaceId` → `200`

Body: any of `displayName`, `subdomain`, `allowedEmbeddingOrigins` (the full
new list; `[]` clears it), `assistantsEnabled` (as in `enforce`; WSChat uses it
to close assistants of a company that switched its CRM off, without a full
`enforce`). Validation as in `POST`, all before the first write.
Name and subdomain go through `updateWorkspaceById` (custom-domain bookkeeping
and caches as upstream); origins through the per-origin upstream method,
removals first. Response: the workspace as in `GET`. Changing the subdomain
changes `url`; links issued before keep pointing at the old host.

### `DELETE /wschat-bridge/workspaces/:workspaceId` → `200`

Body: `{ "confirmSubdomain": "taxi555" }`, which must equal the workspace's
current subdomain (trimmed, any case). Deletes the workspace at once and for
good; nothing is left for upstream's inactivity cleaners.

Refusals, before any write: `404 WORKSPACE_NOT_FOUND` (unknown, or already
deleted: a repeated call answers this, so WSChat can read it as "deleted"),
`409 CONFIRMATION_MISMATCH`, `409 SYSTEM_WORKSPACE` (the workspace named by
`SERVER_ADMIN_WORKSPACE_ID`). A soft-deleted workspace is found and finished.

Order of work:

1. The size of its storage folder is measured (as `…/usage`), then the folder
   is deleted (`FileService.deleteWorkspaceFolder`). Upstream only queues that
   as a `FileWorkspaceFolderDeletionJob`; the queued job still runs and finds
   nothing.
2. Upstream's hard delete, `WorkspaceService.deleteWorkspace(id, false)` (the
   admin panel's path), under its application-uninstall lock (`409
   WORKSPACE_BUSY` while an uninstall runs): every membership is deleted
   (`deleteUserWorkspace`, hard), a member left with no workspace is
   soft-deleted; application uninstall hooks and logic-function resources;
   all syncable metadata (objects, fields, views, roles, agents, …); the schema
   `workspace_…` is dropped (`DROP SCHEMA … CASCADE`, IF EXISTS); the
   workspace and flat-entity caches in Redis are flushed; a custom domain is
   released; the emailing-domain cleanup is queued; the `core.workspace` row is
   deleted, and its foreign keys cascade to the workspace's other core rows
   (API keys, app tokens, assistant grants, applications, invitations, approved
   domains, our `core.keyValuePair` rows, …).
3. Upstream never removes users. Members whose only workspace this was are now
   deleted from `core.user` (cascading their own rows); a user a foreign key
   still holds stays soft-deleted and is counted. Members of other
   workspaces stay. The service user and any server admin
   (`canAccessFullAdminPanel` / `canImpersonate`) are never removed: if
   upstream soft-deleted them, they are restored.

Response:

```json
{ "deleted": true, "workspaceId": "...", "filesBytes": 1048576, "usersRemoved": 3, "usersKept": 1, "usersLeftSoftDeleted": 0 }
```

`filesBytes` is `null` when the storage is not local or could not be measured.

Failure part-way: the folder goes first and upstream's steps can be repeated
(the schema drop is IF EXISTS, deleted memberships are not found again), so
while the `core.workspace` row exists a repeated call finishes the deletion.
Once that row is gone the call answers `404`; what can be left then is only
step 3: members soft-deleted by upstream but not yet removed. Billing is off
here; with billing on, upstream refuses while a subscription is active.

### `GET /wschat-bridge/workspaces/:workspaceId/usage` → `200`

Read-only.

```json
{ "databaseBytes": 8912896, "filesBytes": 1048576, "filesComplete": true, "totalBytes": 9961472, "measuredAt": "<ISO 8601>" }
```

- `databaseBytes`: `pg_total_relation_size` (tables with their indexes and
  TOAST) of every table and materialized view of the workspace schema. The
  workspace's metadata rows in `core` tables are not counted (shared tables,
  no cheap exact split).
- `filesBytes`: regular files under `<STORAGE_LOCAL_PATH>/<workspaceId>`,
  links not followed; `null` with S3 storage. The walk stops after 10 s:
  `filesComplete: false` then, and `filesBytes` is what was counted so far (a
  lower bound). A missing folder is `0`.
- `404 WORKSPACE_NOT_FOUND` for an unknown or deleted workspace.

### `GET /wschat-bridge/workspaces/:workspaceId/members` → `200`

```json
{ "members": [{ "email": "boss@acme.kg", "role": "admin", "service": false, "serverAdmin": false }] }
```

Every current member (soft-deleted users left out), the service user included
and flagged `service`; `role` is `admin` (company admin or standard Admin),
`member` or `other`; `serverAdmin` is `canAccessFullAdminPanel`. Read-only.
Together with `DELETE …/members` this lets WSChat remove members it no longer
has (an old e-mail after a change): `PUT …/members` adds or updates one member
and never removes anyone.

### `POST /wschat-bridge/workspaces/:workspaceId/close-sessions` → `200`

```json
{ "closedMembers": 2, "closedSessions": 3 }
```

Closes every way back in of every member of this workspace except the service
user, including members WSChat does not know: their browser sessions in this
workspace through `UserSessionService.revokeAllSessionsForUser({ workspaceId })`
(the same call as member removal), and their refresh tokens of this workspace
(`core.appToken`, revoked with a reason, so no renewal grace applies).
Sessions and tokens of the same people in other workspaces are not touched.
Idempotent (a second call closes `0`). `404 WORKSPACE_NOT_FOUND` for an
unknown workspace.

- Effect is immediate: a session is resolved on every request and its cache
  entry is deleted by the revocation, so the next request of an open tab is
  refused. An access JWT the browser may hold from a token exchange cannot be
  revoked and lasts at most `ACCESS_TOKEN_EXPIRES_IN` (30 minutes by default).
- Not touched: API keys (WSChat's own and the company's), workflows (they run
  as their application, not as a member session), and assistants' OAuth
  grants (closed by `assistantsEnabled`).

### `PUT /wschat-bridge/workspaces/:workspaceId/members` → `200`

Body: `{ email, firstName, lastName, role: "admin" | "member", locale?, colorScheme? }`.

Idempotent upsert: creates the user if absent (as above), adds the membership
through upstream's join path (seat limit, workspace member, role) if absent,
sets the role, writes the name (always) and locale/theme (only when given),
verifies the e-mail and clears onboarding. Repeating a call that failed half-way
repairs a membership left without its workspace member row. Response: the
member plus `created: true|false`. Demoting the last Admin: `409 LAST_ADMIN`,
nothing changed.

### `DELETE /wschat-bridge/workspaces/:workspaceId/members` → `200`

Body: `{ email }`. Absent user or membership: `{ "removed": false }`.
Otherwise the bridge refuses with `409 LAST_MEMBER` (upstream would suspend and
delete the whole workspace) or `409 LAST_ADMIN`, then calls
`UserService.deleteUserWorkspaceAndPotentiallyDeleteUser`, the
`deleteUserFromWorkspace` mutation's own path: records/views/connected accounts
pass to a successor, the member and membership are removed, and the user is
soft-deleted if this was their last workspace. `{ "removed": true }`.
Just before that call the member's sessions in this workspace are revoked
(`UserSessionService.revokeAllSessionsForUser`): session rows cascade-delete
with the membership and would otherwise leave their cached tokens behind. A
failure there is logged and does not stop the removal; access ends anyway,
since every request checks live membership.

### `POST /wschat-bridge/workspaces/:workspaceId/members/reset-two-factor` → `200`

Body: `{ email }`. Deletes the member's two-factor methods in this workspace
and revokes their backup codes, the same writes as Twenty's own "remove
two-factor method". `{ "reset": true }` when a method existed, `false` when
there was none or the person is not a member. The service user is refused
(`409 SERVICE_USER`).

### `GET /wschat-bridge/workspaces/:workspaceId/api-keys` → `200`

Active (not revoked) keys holding the API role:
`[{ "id", "name", "expiresAt", "createdAt" }]` (ISO dates).

### `POST /wschat-bridge/workspaces/:workspaceId/api-keys` → `201`

Body: `{ "name": "1..100, non-blank", "expiresAt"?: "<ISO date in the future>" }`.
Without `expiresAt` the key gets Twenty's own "Never" (now + 100 years; the
column cannot be empty). Response `{ "id", "name", "expiresAt", "token" }`:
the token is returned once, never stored or logged by the bridge, and cannot
be read again. At most 20 unexpired API-role keys per workspace
(`409 API_KEY_LIMIT_REACHED`). The API role is created on first use.

### `DELETE /wschat-bridge/workspaces/:workspaceId/api-keys/:apiKeyId` → `200`

Revokes the key (it stays listed in Twenty as revoked). Only API-role keys of
this workspace; anything else answers `{ "revoked": false }`. WSChat's own key
answers `409 SERVICE_KEY`.

The company-facing key endpoints never show or count WSChat's own key, and
refuse its name: a company key named `WSChat` (any case, trimmed) answers
`409 RESERVED_KEY_NAME`.

### `POST /wschat-bridge/workspaces/:workspaceId/service-key` → `201`

WSChat's own key for the records API: API role, name `WSChat` (records it
writes show `WSChat` as author), 100-year expiry. Response
`{ "id", "token", "expiresAt" }`; the token is returned once. Each call
rotates: the new key is created first, then every previous `WSChat` key is
revoked, so WSChat is never left without a working key (a failed revoke leaves
an extra valid key that the next rotation removes). `enforce` never revokes
it, since it holds the API role.

### `POST /wschat-bridge/workspaces/:workspaceId/enforce` → `200`

Body: `{ "adminRoleLabel"?: string, "locale"?: "en" | "ru", "assistantsEnabled"?: boolean, "actions"?: { "url": string, "token": string } }`
(`actions`: see "Sample action workflows" and "WSChat token"; also accepted
by `POST …/workspaces`).
Brings a workspace to the rules above;
used once for workspaces created before the service user existed and then on
every full sync as drift repair. Every step checks first, so it is safe to
repeat after a failure part-way. It never removes members (WSChat does that
with `DELETE …/members`).

0. External assistants switched to `assistantsEnabled` (absent: left as they
   are); while off, their grants are revoked (see "External assistants").
   First, so a later failing step never leaves them open.
1. Service user becomes a member with the standard Admin role (repairing a
   half-made membership).
2. Company-admin role created or its label, switches and flags re-applied.
3. Every human on the standard Admin role moves to the company-admin role (after
   step 1, so the last-admin rule is not hit). Humans on any other role than
   company admin or Member are left alone and counted.
4. Owned settings re-applied where they drifted.
5. API role ensured; every active key that does not hold it is revoked (keys
   are issued only through the bridge, so such a key is drift).
6. Pending invitations and approved access domains deleted. Then `actions`,
   when sent, is stored ("WSChat token"); a failure is logged by error type
   only and reported as `actionsTargetStored: false`, never fails the call.
7. Last, after every lockdown step: the WSChat data model is completed; then
   the standard Member role stops reading every AI chat channel
   (`memberRoleFixed`, never fails the call, see "Record visibility"). When
   it fails, the earlier steps stay applied and the call answers
   `500 DATA_MODEL_FAILED` (or `409 SCHEMA_BUSY`); repeating it finishes the
   model. Without `locale` existing labels are left as they are.
8. Then the starter layout ("Starter layout"; names and labels in `locale`,
   English without it). Its failures are listed in `starterLayoutFailed` and
   never fail the call.

**Caller's duty:** before writing records or dictionaries into a workspace,
repeat `enforce` (with a pause of a few seconds, also after `409 SCHEMA_BUSY`)
until it answers `"dataModelReady": true`.

Webhooks and iframe media grants are counted, never changed.

Response:

```json
{
  "assistantsEnabled": false,
  "assistantAuthorizationsRevoked": 0,
  "serviceUserAdded": true,
  "adminRoleCreated": true,
  "adminRoleFlagsFixed": false,
  "memberRoleFixed": false,
  "convertedAdmins": 1,
  "unexpectedRoles": 0,
  "settingsFixed": ["isPasswordAuthEnabled", "editableProfileFields"],
  "invitationsDeleted": 0,
  "approvedDomainsDeleted": 0,
  "iframeMediaPermissions": 0,
  "foreignApiKeysRevoked": 0,
  "activeApiKeys": 0,
  "serviceKeyActive": true,
  "webhooks": 0,
  "actionsTargetStored": true,
  "sso": "not checked",
  "dataModelCreated": ["wschatCall", "person.wschatPhones"],
  "dataModelRepaired": [],
  "dataModelConflicts": [],
  "dataModelReady": true,
  "starterLayoutCreated": ["task.byType", "wschatConversation.open", "wschatConversation.byOutcome", "wschatCall.missed"],
  "starterLayoutRelabelled": ["task.status", "opportunity.stage"],
  "starterLayoutChanged": ["person.index", "company.index", "workflow.quickLead", "workflow.createCompanyFromPerson", "wschatConversation.main", "wschatCall.main"],
  "starterLayoutSkipped": [],
  "starterLayoutFailed": [],
  "starterLayoutVersion": 6
}
```

`sso` is always `not checked`: SSO identity providers live in
enterprise-licensed files the bridge does not import.

### Error codes

| Status | Code | When |
| --- | --- | --- |
| 400 | `INVALID_INPUT` | Body or path parameter invalid |
| 400 | `SUBDOMAIN_INVALID` | Subdomain format |
| 400 | `EMBEDDING_ORIGIN_INVALID` | An origin is not `http(s)://host[:port]` |
| 400 | `TOO_MANY_EMBEDDING_ORIGINS` | More than 20 distinct origins |
| 403 | `WORKSPACE_CREATION_RESTRICTED` | Upstream admin-only creation rule fired (not expected) |
| 404 | `WORKSPACE_NOT_FOUND` | Unknown or deleted workspace |
| 404 | `MEMBER_NOT_FOUND` | Member vanished while answering (not expected) |
| 409 | `MULTIWORKSPACE_DISABLED` | `IS_MULTIWORKSPACE_ENABLED` off and a workspace exists |
| 409 | `WORKSPACE_LIMIT_REACHED` | Upstream cap without an enterprise key (`MAX_WORKSPACES_WITHOUT_ENTERPRISE_KEY`) |
| 409 | `SUBDOMAIN_RESERVED` | Reserved subdomain |
| 409 | `SUBDOMAIN_TAKEN` | Subdomain used by another workspace, deleted ones included |
| 409 | `WORKSPACE_NOT_READY` | Workspace still `PENDING_CREATION` / `ONGOING_CREATION` (PUT, DELETE, PATCH) |
| 409 | `LAST_ADMIN` | Demoting or removing the last Admin |
| 409 | `LAST_MEMBER` | Removing the last member |
| 409 | `API_KEY_LIMIT_REACHED` | 20 unexpired API-role keys already exist |
| 409 | `SERVICE_KEY` | The key is WSChat's own; rotate it through `service-key` |
| 409 | `RESERVED_KEY_NAME` | A company key named `WSChat` |
| 409 | `SERVICE_USER` | The e-mail is the service user's (create, member upsert/removal, login link) |
| 409 | `LAST_SERVER_ADMIN` | Removing the instance's last server admin from their last workspace |
| 409 | `SEAT_LIMIT_REACHED` | Billing seat limit (billing on only) |
| 409 | `ROLE_NOT_FOUND` | The standard Admin/Member role is missing |
| 409 | `ROLE_NOT_ASSIGNABLE` | Role cannot be assigned to users / not entitled |
| 409 | `MEMBER_ROLE_MISSING` | Member has no role, so the last-admin check cannot run |
| 400 | `DICTIONARY_INVALID` | Bad key, label, duplicate key or too many items in a dictionary |
| 409 | `DATA_MODEL_MISSING` | Dictionary field not created yet; run `enforce` |
| 409 | `SCHEMA_BUSY` | The workspace still runs deferred schema operations (index builds) after the bridge waited up to 90 s; repeat later |
| 500 | `WORKSPACE_CREATION_FAILED` | Creation failed and was rolled back, or clean-up failed (message names the id) |
| 500 | `DATA_MODEL_FAILED` | `enforce`: lockdown applied, data model not finished; repeat |
| 409 | `CONFIRMATION_MISMATCH` | `DELETE …/workspaces/:id`: `confirmSubdomain` is not the workspace's subdomain |
| 409 | `SYSTEM_WORKSPACE` | `DELETE …/workspaces/:id` of the `SERVER_ADMIN_WORKSPACE_ID` workspace |
| 409 | `WORKSPACE_BUSY` | `DELETE …/workspaces/:id` while an application uninstall runs; repeat later |
| 500 | `INTERNAL_ERROR` | Anything else; details only in the server log |

Each mutating call logs one line: workspace id, action, masked e-mail.

`503 SERVICE_USER_NOT_CONFIGURED`: `WSCHAT_BRIDGE_SERVICE_USER_EMAIL` is empty
(all workspace endpoints, not the login link).

## External assistants

ChatGPT, Claude and other MCP clients connect through upstream's MCP endpoint
and OAuth server. Here they are allowed per workspace, off by default; WSChat
turns them on only for companies with its API service, through `enforce`.

Storage: one `core.keyValuePair` row (type `CONFIG_VARIABLE`, the workspace's
id, no user, no application, key `WSCHAT_ASSISTANTS_ENABLED`, value `true`);
no row means off. An existing core table, so no migration; upstream reads
`CONFIG_VARIABLE` rows only with an empty `workspaceId`, and the row goes with
the workspace (cascade). It is read on every gated request, never cached.

Gate (`WschatBridgeAssistantsGateMiddleware`, bound by this module to `/mcp`,
`/mcp/*`, `/oauth/*`, `/.well-known/*`; every refusal is Nest's unknown-route
`404`):

1. The workspace is the one of the request host (`имя.<base>` or a custom
   domain, as upstream resolves it). The service host (`DEFAULT_SUBDOMAIN`,
   e.g. `crm.<base>`), the API host and unknown hosts have none: always closed.
2. That workspace must have assistants on.
3. Every credential sent must belong to that same workspace: the bearer on
   `/mcp` (its JWT `workspaceId`; an unreadable bearer or a session cookie
   without bearer is refused), and on any `/oauth/*` path the `refresh_token`
   / `token` JWTs and the authorization `code` (looked up as upstream stores
   it, SHA-256 in `core.appToken`). Payloads are decoded without verification:
   the gate only refuses, upstream verifies what passes.
4. `grant_type=client_credentials` is refused on every host (confidential apps
   installed in one workspace; no assistant uses it).

`POST /mcp` with no credentials at all passes on an allowed host, so upstream
answers `401` with the `WWW-Authenticate` discovery header. OAuth paths are
matched case-insensitively and credentials are read from the body on any
`/oauth/*` path, as Express routes `/OAuth/Token/` to the token endpoint too.
`/.well-known/api-catalog` is closed with the rest (it points to the OAuth
metadata).

Consent: `WschatBridgeAuthorizeAppGuard`, a global guard, refuses the
`authorizeApp` mutation (`NotFoundException`) unless the session's workspace,
the one the code would be bound to, has assistants on.

Switching off: the gate closes at once; `apply` (and every later `enforce`
while off) also revokes every active authorization of OAuth-only applications
in the workspace (dynamically registered MCP clients and the Twenty CLI) with
upstream's `revokeAuthorizationByIdForWorkspace`, which drops the cached row.
Their access tokens are checked against it on every request, so they stop
working on REST and GraphQL as well, not only on `/mcp`; refresh fails too.
Switching on again does not restore them: the person connects again. Grants of
other applications are not touched; access tokens without a user
(client-credentials) carry no grant and live until they expire
(`APPLICATION_ACCESS_TOKEN_EXPIRES_IN`, 30 minutes by default).

The gate does not depend on `WSCHAT_BRIDGE_SECRET`: with the bridge off,
assistants are closed everywhere. API keys still work on REST/GraphQL; on
`/mcp` they follow the same rule.

Front: the AI settings show the MCP tab and the MCP card of the overview only
when `GET /.well-known/oauth-protected-resource/mcp` on the same host answers
(`modules/wschat/hooks/useWschatAssistantsAllowed.ts`).

## WSChat data model

Created at workspace creation and completed by `enforce`, all owned by the
workspace custom application, all fields read-only in the UI except
`task.wschatShow`, which people tick in the CRM (`isUIEditable: false`; the
records API does not check that flag, so WSChat's key writes them). A new
caller field shows in record pages by itself: the standard FIELDS widgets
declare `newFieldDefaultVisibility: true` (`fieldRecordPageViewFieldOnCreate`).

Polling tasks put on a client later: adding or removing a task target does not
touch the task's `updatedAt` (no hook does; only deleting a task soft-deletes
its targets, `task-post-query-hook.service.ts`). Poll `taskTargets` instead:
`filter=or(createdAt[gte]:"…",updatedAt[gte]:"…",deletedAt[gte]:"…")` (trashed
rows come back only when the filter names `deletedAt`); each row carries
`taskId` and `targetPersonId` (or `targetCompanyId` / `targetOpportunityId`).
The app removes a target with a soft delete (`useUpdateJunctionRelationFromCell`). Each `*Id` field is unique and is the upsert match key of
its object. Definitions, universal identifiers and both label sets (`en`,
`ru`) are in `constants/wschat-bridge-data-model.constant.ts`.

Closed lists are SELECT fields with fixed option values (labels follow
`locale`), so workflow filters can only match real values; the records API
rejects any other value. Channel values (`ch`): `WHATSAPP`, `WHATSAPP_BUSINESS`,
`TELEGRAM`, `INSTAGRAM`, `WIDGET` (Website / Сайт), `PHONE`, `OTHER`.

| Object | Field | Type | Values |
| --- | --- | --- | --- |
| person | `wschatContactId` (unique), `wschatMessengers` (all messengers in one readable line), `wschatPhones` (phones exactly as WSChat has them), `wschatTelegram` (@username), `wschatTelegramId`, `wschatInstagram`, `wschatWhatsappId` (WhatsApp's identifier when the number is hidden) | TEXT | |
| person | `wschatSource`, `wschatLastChannel` | SELECT | ch |
| person | `wschatUrl` | LINKS | |
| person | `wschatLastContactAt` | DATE_TIME | |
| person | `wschatImported` | BOOLEAN, default `false`, not null | |
| opportunity | `wschatLeadId` (unique) | TEXT | |
| opportunity | `wschatSource` | SELECT | ch |
| opportunity | `wschatUrl` | LINKS | |
| task | `wschatTaskId` (unique) | TEXT | |
| task | `wschatType` | SELECT, per company | dictionary `taskTypes` |
| task | `wschatAuthor` | SELECT | `EMPLOYEE`, `ROBOT`, `OTHER` |
| task | `wschatUrl` | LINKS | |
| task | `wschatImported` | BOOLEAN, default `false`, not null | |
| task | `wschatShow` ("Show in WSChat" / «Показать в WSChat») | BOOLEAN, default `false`, not null, **editable in the UI** | |
| company | `wschatContactId` (unique), `wschatPhones` | TEXT | |
| company | `wschatUrl` | LINKS | |
| company | `wschatImported` | BOOLEAN, default `false`, not null | |
| wschatConversation | `wschatConversationId` (unique), `outcomeNote` | TEXT | |
| wschatConversation | `channel` | SELECT | ch |
| wschatConversation | `source` | SELECT, per company | dictionary `sources` |
| wschatConversation | `state` | SELECT | `OPEN`, `CLOSED` |
| wschatConversation | `outcome` | SELECT, per company | dictionary `outcomes` |
| wschatConversation | `outcomeTone` | SELECT | `SUCCESS`, `REFUSAL`, `POSTPONED`, `JUNK` |
| wschatConversation | `closedBy` | SELECT | `EMPLOYEE`, `ROBOT`, `CLIENT`, `AUTO` |
| wschatConversation | `lastMessageFrom` | SELECT | `CLIENT`, `EMPLOYEE`, `ROBOT` |
| wschatConversation | `startedAt`, `closedAt`, `lastMessageAt` | DATE_TIME | |
| wschatConversation | `isNewClient` | BOOLEAN | |
| wschatConversation | `wschatUrl` | LINKS | |
| wschatConversation | `wschatImported` | BOOLEAN, default `false`, not null | |
| wschatConversation | `wschatReady`, `wschatQueueOpen` | BOOLEAN, default `false`, not null; visibility facts | |
| wschatConversation | `wschatAssigneeId`, `wschatHandoffId`, `wschatQueueId`, `wschatGroupKey`, `wschatContactKey` | TEXT; visibility facts | |
| wschatConversation | `person` → person, `responsible` → workspaceMember | RELATION (many-to-one) | |
| wschatCall | `wschatCallId` (unique), `outcomeNote`, `summary` | TEXT | |
| wschatCall | `direction` | SELECT | `INBOUND`, `OUTBOUND` |
| wschatCall | `status` | SELECT | `COMPLETED` (Answered), `MISSED`, `DECLINED`, `FAILED` |
| wschatCall | `channel` | SELECT | `PHONE`, `WHATSAPP_BUSINESS`, `WHATSAPP`, `TELEGRAM`, `OTHER` |
| wschatCall | `outcome` | SELECT, per company | dictionary `outcomes` |
| wschatCall | `startedAt` | DATE_TIME | |
| wschatCall | `durationSeconds` | NUMBER | |
| wschatCall | `wschatUrl` | LINKS | |
| wschatCall | `wschatImported` | BOOLEAN, default `false`, not null | |
| wschatCall | `wschatViewerIds` | ARRAY (text); visibility fact | |
| wschatCall | `wschatOpenToAll` | BOOLEAN, default `false`, not null; visibility fact | |
| messageChannelMessageAssociation (system) | `wschatMailCategories` | ARRAY (text), null = not checked; written by the Gmail category job, see "Mail" | `primary`, `promotions`, `social`, `updates`, `forums` |
| messageChannelMessageAssociation (system) | `wschatMailTrashLabels` | ARRAY (text), null = not moved to the mailbox trash; Gmail labels kept for the return, see "Mail" | — |
| messageChannelMessageAssociation (system) | `wschatMailTrashExternalId` | TEXT, `"<trash>:<uid>"` of the message in the mailbox trash, see "Mail" | — |
| wschatCall | `person` → person, `answeredBy` → workspaceMember, `conversation` → wschatConversation | RELATION (many-to-one) | |

A SELECT cannot be created without options (`validate-field-metadata-input-options.util.ts`),
so the per-company fields start with one placeholder option `NOT_SET`
(Not set / Не задано). It is kept forever and never written by WSChat;
removing it would only blank records holding it (none). Fixed option lists are
set at creation; enforce does not rewrite them (a type mismatch is reported
in `dataModelConflicts`, never altered).

Both custom objects also have Twenty's standard `name` (WSChat writes a short
title there). Relations add a list on the target object whose name Twenty
computes from its English label, so it is the same in every workspace:
`wsChatConversations` and `wsChatCalls` on person,
`wsChatConversationsResponsible` and `wsChatCallsAnswered` on workspaceMember,
`wsChatCalls` on wschatConversation. Their labels follow `locale`.

**Busy schema.** A schema-changing migration is refused while the workspace
still has deferred schema operations (`build_index`, `validate_foreignKey`,
`rebuild_object`) PENDING or IN_PROGRESS
(`workspace-migration-runner.service.ts`, `in-flight-deferred-workspace-operations.service.ts`).
By default upstream defers index builds to a background job, so one migration
blocked the next. The bridge runs its migrations with
`shouldDeferActions: false`, as upstream upgrade commands do: indexes are built
inside the call and leave nothing pending. Where a call has no such switch
(`updateManyObjects`) or another change is still running, the bridge retries
with growing pauses (1 s doubling to 10 s, at most 90 s in total) and then
answers `409 SCHEMA_BUSY`. The same applies to the dictionaries endpoint.

Ensure, step by step (each step re-reads metadata, so a run that stopped
part-way is finished by the next one):

1. Each missing custom object: `ObjectMetadataService.createOneObject` (one
   workspace migration each; it also creates the default view and a left
   navigation item).
2. Object labels / reactivation: one `updateManyObjects` call.
3. All missing fields of all objects: ONE `FieldMetadataService.createManyFields`
   call (one migration, relations included).
4. Labels and reactivation of existing fields and of the relation lists: one
   `updateOneField` per changed field.
5. Missing visibility indexes: one migration (see "Record visibility").

A fresh workspace therefore costs 4 migrations in English and 9 in Russian (the
5 relation lists are created with English labels, to keep their names stable,
then relabelled). An object or field with our name that is not ours (another
universal identifier) or has another type/uniqueness is never touched and is
reported in `dataModelConflicts`; fields of a missing or foreign object are
reported there too. A company admin with the data-model permission can
deactivate or delete our fields and objects: a deactivated one is
reactivated with its data; a deleted one is recreated empty, and WSChat must
send its records again.

Records access: the API role, Member and company admin have record access to
all objects (role-level switches), which covers custom objects too.

### `PUT /wschat-bridge/workspaces/:workspaceId/dictionaries` → `200`

```json
{
  "outcomes": [{ "key": "SOLD", "label": "Продано", "color": "green" }, { "key": "OLD_REASON", "label": "Старое", "archived": true }],
  "taskTypes": [{ "key": "CALL_BACK", "label": "Перезвонить" }],
  "sources": [{ "key": "C_101", "label": "WhatsApp · 778443300" }],
  "locale": "ru"
}
```

Each list is optional and independent; WSChat sends the full current list.
`outcomes` is applied to both `wschatConversation.outcome` and
`wschatCall.outcome`, `taskTypes` to `task.wschatType`, `sources` (the
company's channel connections; a disconnected one is archived) to
`wschatConversation.source`.

- `key` = option value: UPPER_SNAKE_CASE (`^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$`, no
  double underscore), at most 63 characters, not `NOT_SET`, unique in the list.
- `label`: 1..52 characters, no comma (Twenty's option label limit is 63 and the
  archive suffix must fit). `color`: one of Twenty's tag colours (`red`, `ruby`,
  `crimson`, `tomato`, `orange`, `amber`, `yellow`, `lime`, `grass`, `green`,
  `jade`, `mint`, `turquoise`, `cyan`, `sky`, `blue`, `iris`, `violet`,
  `purple`, `plum`, `pink`, `bronze`, `gold`, `brown`, `gray`); default: the
  current one, else `gray`. At most 200 items.
- Missing options are added; a different label or colour is updated;
  `archived: true` keeps the option (records keep it) and suffixes its label
  with « (archived)» / « (архив)» (`locale`, default `en`; never twice) and
  moves it after the live ones. Options absent from the request are kept as
  they are and counted in `orphanOptions`; options are never deleted
  (deleting one blanks it on every record:
  `workspace-schema-enum-manager.service.ts`). Order = request order, archived
  after, orphans after, `NOT_SET` last.
- One `updateOneField` (one workspace migration) per field whose options
  really changed: a changed outcomes list costs 2, task types 1, an unchanged
  request 0. Changing the set of values rewrites the enum column of that
  object's table.

Response: `{ "outcomes": { "added", "relabelled", "archived", "orphanOptions", "total" }, "taskTypes": { ... } }`
(outcomes counted on the conversation field). Errors: `400 DICTIONARY_INVALID`
(message names the list and the problem), `409 DATA_MODEL_MISSING` (the field
does not exist yet: run `enforce`), `409 SCHEMA_BUSY` (repeat later).

## Starter layout

What a new workspace looks like on day one, so it resembles the CRM working
with WSChat; companies change it as they like
(`services/wschat-bridge-starter-layout.service.ts`, definitions in
`constants/wschat-bridge-starter-layout.constant.ts`).

**Labels of shipped option lists.** Upstream does not translate option labels
(`fieldMetadataOption` is not in `TRANSLATABLE_PROPERTIES_BY_METADATA_NAME`),
so a Russian workspace showed `To do` / `In progress` / `Done`.

| Field | Values → `ru` labels |
| --- | --- |
| `task.status` | `TODO` Открыта, `IN_PROGRESS` В работе, `DONE` Выполнена |
| `opportunity.stage` | `NEW` Новая, `SCREENING` Квалификация, `MEETING` Встреча, `PROPOSAL` Предложение, `CUSTOMER` Клиент |

- Only an option whose label still equals the shipped English one is
  relabelled; a label the company changed is never overwritten. Values never
  change (WSChat writes `TODO`/`DONE`), and a label-only change leaves the
  enum column alone (`field-metadata-option-enum-schema.service.ts`).
- Written with `updateOneField` as the workspace's custom application, which
  makes it a workspace *override* of the standard option
  (`compute-field-metadata-option-operations-for-field.util.ts`); the base
  label stays as shipped. `synchronizeTwentyStandardApplicationOrThrow` runs at
  workspace creation, not on upgrades; should a future upgrade command still
  reset the labels to English, the rule "relabel while it reads as shipped"
  runs on every `enforce` and puts them back, with no extra cost otherwise.

**Starter views** (version 1), once per layout version (positions in the table below as created since 27.11):

| Object | View | Shape |
| --- | --- | --- |
| task | By type / По типу | board grouped by `wschatType`, listed first (position −1); upstream's "By status" and the others stay |
| wschatConversation | Open / Открытые | `state` is `OPEN`, newest `lastMessageAt` first |
| wschatConversation | By outcome / По итогам | board grouped by `outcome` |
| wschatCall | Missed / Пропущенные | `status` is `MISSED`, newest `startedAt` first |

- Built with upstream's own view utils (`fromCreateViewInputToFlatViewToCreate`,
  `buildCompleteViewChildrenFlatOperations`) and run as one workspace migration
  per view through `WorkspaceMigrationValidateBuildAndRunService`, like the AI
  tool's `CompleteViewUpsertService` (which takes no position and no universal
  identifier). Each view has a fixed universal identifier and is owned by the
  workspace custom application. Records are not touched.
- Board columns: upstream creates one per active option when the view is
  created and, when options change later, one per new option
  (`recompute-view-groups-on-flat-field-metadata-options-update.util.ts`). It
  appends them after every existing column, the placeholder and "no value"
  included, so after each `PUT …/dictionaries` that really changed a field the
  bridge reorders only OUR boards still grouped by that field: known columns
  keep the company's order, new ones follow in dictionary order, then the
  placeholder `NOT_SET` (always hidden: nobody holds it) and "no value" last.
  Archived dictionary entries keep their column (they are still options).
- Once: the applied version is a `core.keyValuePair` row of the workspace
  (`CONFIG_VARIABLE`, key `WSCHAT_STARTER_LAYOUT_VERSION`). Versions are
  walked in order and each one is recorded as soon as it is complete, so a
  view the company deleted or changed is never brought back. A version that
  is not complete (a failure, or version 4 waiting for `actions`) stops the
  walk there; the next call resumes at it. Until 27.11 the version was written
  only after the last one, so a workspace created without `actions` stayed at
  0 and every `enforce` walked version 1 again. A run that failed part-way
  creates the missing views next time and skips those already there (by
  universal identifier).
- To ship more later: raise `WSCHAT_BRIDGE_STARTER_LAYOUT_VERSION` and tag the
  new views with it.

**Main views** (`services/wschat-bridge-starter-index-views.service.ts`), edited
with upstream's view and view-field utils in one workspace migration; columns
are only added, moved or hidden, never deleted.

A custom object has two "All …" tables: the INDEX view (`key = INDEX`,
position 0, engine-made, named by the template `All {objectLabelPlural}`) and
the initial view `createOneObject` adds for an object of the workspace's own
application (`computeInitialObjectViewToCreate`: `All <label plural>` as it
was at creation, position 1, not engine-made, universal identifier from
`getInitialObjectViewUniversalIdentifier`). The app opens the first non-INDEX
view by position (`computeObjectViewTargetIds`), so people see the initial
view. Standard objects have only the INDEX table.

| Version | Object | View | Change |
| --- | --- | --- | --- |
| 2 | person | INDEX | wschatLastContactAt, wschatLastChannel, wschatUrl appended, unless already on the view (shown or hidden) |
| 2 | company | INDEX | wschatPhones, wschatUrl appended, same rule |
| 5 | wschatConversation | initial | renamed All conversations / Все обращения, moved to position 0; columns name, person, channel, state, outcome, responsible, lastMessageAt, lastMessageFrom, startedAt, wschatUrl, the others hidden after them |
| 6 | task | INDEX, and our "By type" board | `wschatShow` appended, same rule as version 2 |
| 10 | wschatConversation | initial | `source` appended, same rule as version 2 |
| 5 | wschatCall | initial | renamed All calls / Все звонки, position 0; columns name, person, direction, status, channel, startedAt, durationSeconds, answeredBy, outcome, summary, wschatUrl |

- Version 2 used to rename and reshape the INDEX views of conversations and
  calls (through overrides, as INDEX is engine-made). Version 5 puts them back
  first (`services/wschat-bridge-index-view-revert.service.ts`): while the
  effective name is one of ours and exactly our columns are shown, each
  overridden engine column is rewritten to its base position and visibility
  (an update equal to the value beneath drops the override), the name too,
  and columns version 2 added are removed; anything else is the company's and
  goes to `starterLayoutSkipped` (`wschatConversation.index`,
  `wschatCall.index`). The view picker lists the INDEX view only while it is
  the open view (`computeViewPickerVisibleViews`), whatever its overrides.
- Version 5 changes the initial view only while untouched: named
  `All <label plural>` in one of our labels or the current one, and every
  column shown and among upstream's first columns (`name`, `createdAt`,
  `createdBy`, `updatedAt`, `updatedBy`). The view belongs to the workspace's
  own application, so a company's edits change it directly: a rename, a
  hidden or an added column is seen, a moved or deleted one is not. A touched
  view goes to `starterLayoutSkipped`; one already carrying our name is left
  as it is.
- Starter views of version 1 sit at positions 2–3 on these objects (since
  27.11; earlier workspaces have them at 1–2), so they never tie with the
  initial view.
- Report: `starterLayoutChanged` (main views written), `starterLayoutSkipped`.

**Field icons** (version 7, `services/wschat-bridge-field-icons.service.ts`):
`task.wschatShow` gets `IconWschat` (the fork's front registers it, WSCHAT.md)
while it still has `IconMessageShare`, the icon it was created with; another
icon is the company's (`starterLayoutSkipped`). New workspaces create the
field with `IconWschat` already. Changed: `starterLayoutChanged`.

**Visibility facts** (version 8, `services/wschat-bridge-hidden-facts.service.ts`):
the columns upstream shows for a new field (INDEX tables, record-page FIELDS
widgets, any other view of the two objects) are hidden for the nine visibility
facts, in one migration (`starterLayoutChanged`: `visibilityFacts`). Once: a
company that shows them again keeps them.

**Sample workflows** (version 3, `services/wschat-bridge-sample-workflows.service.ts`):
upstream's `prefillWorkflows` creates "Quick Lead" (manual) and "Create company
when adding a new person" (on `person.upserted` of `emails`, people from e-mail
and calendar sync excluded), both ACTIVE. The second one fired on every person
WSChat wrote and failed at its first CODE step, as code execution is disabled
here. Both are switched off with the Deactivate button's service, which also
drops them from the automated trigger map (built from ACTIVE versions only,
`workspace-workflow-automated-trigger-map-cache.service.ts`), so records
written afterwards start no run. Only a workflow still in its shipped state
is touched: exactly one version, upstream's id (derived from the workspace id,
`getWorkflowPrefillIds`), and ACTIVE; editing an active version always makes a
new one, so an edited workflow is reported in `starterLayoutSkipped`. Switched
off ones go to `starterLayoutChanged` (`workflow.quickLead`,
`workflow.createCompanyFromPerson`). Past runs are kept. A company can switch
them on again or build its own as usual.

**Mail menu item** (version 9, `services/wschat-bridge-mail-navigation.service.ts`):
«Почта» / "Mail" (in `locale`), a workspace-level LINK item to the front page
`/mail` (see "Mail" below), icon `IconMail`, owned by the workspace custom
application, fixed universal identifier. Placed right after Companies/People
(whichever comes last; halfway to the next item), else first in the standard
workspace section. LINK and not NATIVE_PAGE: a native page needs a new
`NativePageKey`, which a database check and upstream's validation pin to
`workflows`/`agents`; an internal LINK is a router link readable by every
member. Once per workspace (the layout version), so a deleted item is not
brought back; a workspace that already links `/mail` gets nothing
(`starterLayoutSkipped: navigation.mail`). Created: `starterLayoutCreated:
navigation.mail`.

## Mail

The front page `/mail` (`twenty-front` `modules/wschat`, WSCHAT.md) lists the
viewer's own mail: incoming and sent, people outside the CRM included. Server:
`core-modules/messaging/my-timeline-threads.resolver.ts`, core GraphQL query

```graphql
getMyTimelineThreads(page: Int!, pageSize: Int!, box: MyTimelineThreadsBox = ALL, search: String,
                     category: MyMailCategory, folderName: String): MyTimelineThreadsWithTotal!
getMyMailLabels: MyMailLabels!   # categories: [MyMailCategory!]!, folderNames: [String!]!
getMyMailTrash: MyMailTrash!     # canDeleteInMailbox: Boolean!, retentionDays: Int!
deleteMyMailThreads(messageThreadIds: [UUID!]!, alsoInMailbox: Boolean!): [MyMailThreadChange!]!
restoreMyMailThreads(messageThreadIds: [UUID!]!): [MyMailThreadChange!]!
# box: ALL | INBOX (an own incoming message) | SENT (an own outgoing message) | TRASH (see below)
# MyMailThreadChange: messageThreadId, outcome (DONE | CRM_ONLY | FAILED), reason
#   (MAILBOX_NOT_SUPPORTED | MAILBOX_TRASH_NOT_FOUND | MAILBOX_MOVE_FAILED | MAILBOX_UNREACHABLE |
#    MESSAGE_GONE_FROM_MAILBOX); a code, the page words it in the viewer's language
# MyMailCategory: PRIMARY | PROMOTIONS | SOCIAL | UPDATES | FORUMS
# MyTimelineThread: id, subject, lastMessageBody (≤280 chars), lastMessageReceivedAt,
#   lastMessageDirection (INCOMING | OUTGOING), lastMessageIsDraft, numberOfMessagesInThread,
#   counterpart (TimelineThreadParticipant: sender of an incoming last message,
#   first recipient of an outgoing one, never one of the viewer's addresses), counterpartCount,
#   isToSelf (every address on the last message is the viewer's own), channel
```

- Own mail only, whatever the visibility settings: the channels are the
  EMAIL/EMAIL_GROUP message channels of the caller's own connected accounts in
  this workspace (`connectedAccount.userWorkspaceId`), and every SQL condition
  (box, order, search, summary) is bound to them. A colleague's channel never
  enters the query, even shared with everyone. Signed-in people only: API
  keys, apps, assistants and impersonation are refused.
- A thread is listed when one of its messages is in an own channel; subject,
  preview, count and counterpart come from own messages only, so a message
  that is only in a colleague's mailbox is not summarised. Opening a thread
  uses upstream's side panel (an owner's thread is always SHARE_EVERYTHING).
- Newest own message first (`max_received_at DESC NULLS LAST`, then thread
  id), page size at most 50; `search`: every word (the first 5) must match
  the subject, an address or a name of an own message of the thread. Per
  page, own messages are counted per thread with one GROUP BY and only the
  last own message of each thread is read (the first 1120 characters).
  The page counts the pages it fetched and skips forward past a page that
  only repeats threads already shown; a short page ends the list.
  The page's search box sends it 400 ms after typing stops, within the open tab.
- The page refreshes its first page when the window regains focus and every
  minute while open and visible (not while a search is being typed), merging
  by thread id so pages already loaded stay.
- Rows: a message whose every address is the viewer's own reads «Себе»
  (`isToSelf`), an empty subject «(без темы)» next to the text.
- Sorting the inbox (a row of choices under «Входящие» only, scrolling
  sideways when long; hidden while a search is applied, which looks through
  the whole inbox as in Gmail, and back with the same choice once the search
  is cleared): Gmail categories, then the folders of the viewer's other
  mailboxes. `getMyMailLabels` says what there is: categories only when some
  own incoming message has one (one query, a `bool_or` per category; then
  PRIMARY always first, the others only if they occur), folders of own non-Gmail mailboxes holding incoming mail
  (presence only, no counts). No categories but folders: the first choice is
  «Все» (no filter). Neither: no row.
  - `category`: one own message of the thread (of the box's direction) has it.
    PRIMARY also takes messages with no categories or not checked yet, so
    other providers' mail and archived mail stay reachable. Before the field
    below exists, PRIMARY filters nothing and the other categories find nothing.
  - `folderName`: the server finds folders of that name among the caller's own
    non-Gmail mailboxes only (`core.messageFolder`) and keeps threads with an
    own message linked to one (`messageChannelMessageAssociationMessageFolder`,
    written by the import). No such folder: nothing.
- Not done: read/unread, archiving.

### Delete and «Корзина»

A thread is shared: one `messageThread` holds the message for every mailbox
of the workspace that has it. So «Удалить» never deletes the thread or its
messages; it soft-deletes the caller's **own links**
(`messageChannelMessageAssociation`) to the thread's messages, in the caller's
own mailboxes exactly as the list picks them (`findOwnMailChannels`; never a
mailbox shared by a colleague). A colleague who has the message keeps it; a
thread where the caller has no own link is left alone and not reported.
Server: `my-mail-trash.resolver.ts`, `services/my-mail-threads-{delete,restore}.service.ts`,
`services/my-mailbox-trash.service.ts` (IMAP), `services/my-timeline-threads-trash.service.ts`
(the list). Same guard as the list: the person's own session only.

- The question «Удалить переписку?»: «Только в CRM» or «И в почтовом ящике»
  (offered only when `getMyMailTrash.canDeleteInMailbox`: the field below
  exists and one own mailbox is IMAP). The row's trash button and the
  side panel's «Удалить» on a `messageThread` both ask it
  (`DeleteRecordsCommand.tsx` routes that object to
  `modules/wschat/components/WschatDeleteMailThreadsCommand.tsx`; every other
  object deletes as upstream). After any answer the page reloads its list
  from page 1 (browser event `wschat-mail-changed`) and a toast says what
  happened; a failure carries its reason.
- Only in the CRM: the own links are soft-deleted (repository `softDelete`),
  nothing reaches the mail server.
- In the mailbox too (IMAP only). The mailbox must connect, announce both
  `MOVE` and `UIDPLUS` (without MOVE imapflow copies and then always
  expunges, and without UIDPLUS that expunge removes every message flagged
  deleted in the folder), have a trash (special use `\Trash`, else a name
  that reads as a trash, `getStandardFolderByRegex`) and that trash must not be
  a folder the import reads (`core.messageFolder`: any folder of the mailbox
  under "all folders", only `isSynced` ones under "selected folders", as
  `imap-get-message-list.service.ts` picks them), or the import would read the
  moved mail back. Otherwise the thread is FAILED (MAILBOX_NOT_SUPPORTED,
  MAILBOX_TRASH_NOT_FOUND, MAILBOX_UNREACHABLE) and nothing changes.
  - A message is recognised only by its exact Message-ID: a header SEARCH
    (which matches substrings) only picks candidates, their envelopes decide.
    The import stores a real id `<…@…>`; a message without one carries its uid
    instead (`imap-get-messages.service.ts`) and is never recognised on the
    server (`utils/match-mailbox-message-id.util.ts`): a thread with such an own
    message is refused for the mailbox (MAILBOX_NOT_SUPPORTED) before anything
    happens.
  - Before the first move every message of the thread is checked at its uid
    (`"<folder>:<uid>"` in `messageExternalId`): one that is not there or is
    another message fails the whole thread with MESSAGE_MOVED_IN_MAILBOX
    (moved in the mail app, or UIDVALIDITY changed), nothing moves; «Только в
    CRM» stays possible.
  - Labels (Gmail's, `[]` elsewhere) are written to `wschatMailTrashLabels`
    while the link lives, then `UID MOVE` of exactly those uids (a list, never
    a range). The place in the trash comes from the COPYUID map; a uid the map
    lacks is first looked for in its folder (still there: not moved, labels
    cleared, MAILBOX_MOVE_FAILED), then by exact search in the trash, else
    stays unknown (`null`); it is written to
    `wschatMailTrashExternalId` and the link is soft-deleted.
  - A refused or unanswered MOVE is read back from the folder: what is still
    there failed (labels cleared, MAILBOX_MOVE_FAILED), what left is finished as
    moved. A broken connection: FAILED MAILBOX_UNREACHABLE and the labels stay,
    so the next attempt finds the message in the trash (exact Message-ID) and
    finishes. What did move is written even when another folder fails, so the
    CRM never claims a moved message is still in place.
  - A message already in the trash folder, a link of a mailbox that is not IMAP
    or with an unreadable external id: deleted in the CRM only (CRM_ONLY,
    MAILBOX_NOT_SUPPORTED for the not-IMAP case).
- Fields on `messageChannelMessageAssociation`, created by `enforce`:
  `wschatMailTrashLabels` (ARRAY of text; `null` the mailbox was not touched,
  otherwise the Gmail labels kept for the return) and
  `wschatMailTrashExternalId` (TEXT, `"<trash>:<uid>"` in the mailbox trash).
  Until both exist nothing reads or writes them and «И в почтовом ящике» is
  refused (and not offered); CRM-only deletion and «Корзина» work.
- «Корзина» (`box: TRASH`, the fourth tab): threads with an own soft-deleted
  link to a living message of a living thread; count, last message, subject
  and people come from those links. No inbox sorting there; the search works.
  Other boxes never see a deleted link. A line on top says how long the trash
  keeps mail (`workspace.trashRetentionDays`); an empty trash says so with
  the same line.
- «Восстановить»: per own deleted link of the thread. A living twin for the
  same mailbox and message (the import brought it back, or it was deleted
  twice) makes the deleted one surplus: it is destroyed, the newest deletion
  being the one kept when there is no living link. `null` labels: restored as
  is. Otherwise the message is looked for in the mailbox trash at
  `wschatMailTrashExternalId` (its envelope checked), else by exact Message-ID
  (the newest of several exact matches; nothing else is touched). Exactly one
  message is moved back to its folder (Gmail: "All Mail", and the inbox if that
  move is refused); its new uid comes from the COPYUID map or an exact search
  in its folder, goes to `messageExternalId`, Gmail labels are put back (each
  alone if Gmail refuses the set), both fields are cleared and the link
  restored; a connection lost while the labels go back answers FAILED and
  keeps them for the next attempt. Not in the trash but in its folder (put
  back in the mail app, or by an attempt cut off before the labels): the new
  uid, and the kept labels go back on it. Nowhere, or no real Message-ID and
  no recorded place: restored in the CRM as it is, CRM_ONLY with
  MESSAGE_GONE_FROM_MAILBOX (the text in the CRM is intact). A server that no
  longer announces MOVE/UIDPLUS: the trash is not touched; not found in its
  folder, the link is restored in the CRM with MAILBOX_NOT_SUPPORTED and the
  page asks to take the message out of the trash in the mail app. A refused move or
  no connection: FAILED, the link stays in the trash.
- One thread that fails (a database write included) is answered FAILED and
  the others go on; at most `TIMELINE_THREADS_MAX_PAGE_SIZE` (50) threads per
  call. The page sends a larger selection in batches of 50, one after
  another; a batch that fails stops the rest, what was done is reported as
  usual and a second message says not everything was processed.
- Writes: chunks of at most 100 rows, every one also bound to the own
  mailboxes; labels and ids are bookkeeping writes without record events,
  soft delete / restore / destroy go through the repository like the records
  API. Logs carry no addresses or subjects.
- After `trashRetentionDays` (14 by default) the workspace trash cleanup
  destroys the deleted links for good; the message in the CRM then has no own
  link left (another mailbox's link keeps it). Until then the message cleaner
  counts a deleted link as a reference (`findReferencedMessageIds`), and the
  removal of a mailbox (`deleteMessageChannelMessageAssociationsByChannelId`)
  and a blocked sender (`messaging-blocklist-item-delete-messages.job.ts`)
  take the deleted links too (`withDeleted`). Deletions the import asks for by
  external id (`deleteMessagesChannelMessageAssociationsAndRelatedOrphans`) are
  left as they were: they reach only living links, so a uid that left its
  folder through our own move never takes a link out of «Корзина».
- A message deleted in the mail app itself goes to «Корзина» on its own (IMAP
  only; see "Deleted in the mail app" below). A later full resync of the
  mailbox may import a CRM-only deleted message again as a new link (the
  mirror job, or restoring, then destroys the deleted twin).

### Deleted in the mail app

The import reads only new uids and never notices a removal, so the CRM looks
at the mailbox trash instead of comparing folders. Job `WschatMailTrashMirrorJob`
(messaging queue, `modules/messaging/wschat-mail-trash-mirror`) is queued by
the same call as the Gmail categories job after every mailbox sync
(`enqueue-wschat-mail-categories.util.ts`: two jobs, each deduplicated per
mailbox, one failing to queue or to run never stops the other). It works only
when both trash fields exist (asked of the metadata cache, no column touched
otherwise) and only for an IMAP mailbox of this workspace.

- In the mailbox it only reads: `LIST` (the trash, as deletion finds it, and the folders to ask),
  `STATUS`, `UID SEARCH` and `UID FETCH` of envelopes. Never a move, a flag or
  an expunge, so neither `MOVE` nor `UIDPLUS` is needed. One connection per
  run, closed at the end.
- No trash, or a trash the import reads (the same check as «И в почтовом
  ящике»): nothing to do.
- Cursor per mailbox in the app cache, not in the database
  (`module:messaging`, `wschat-mail-trash-cursor:<workspace>:<channel>` →
  `{ uidValidity, highestUid }` of the trash, kept 30 days and renewed on
  each write). `STATUS` with no uid past the cursor: nothing is read. Cursor
  lost (cache cleared, expired) or another UIDVALIDITY: the trash is read
  again from the start, bounded by its size (Gmail empties it after 30 days)
  and harmless, since a link already in «Корзина» is no longer living and is
  skipped.
- Per run at most 500 new trash uids (oldest first, the rest wait for the
  next sync), handled by 100: their envelopes, then the cursor moves past
  them.
- "Deleted in the mailbox" means all of: the trash message has a real
  Message-ID (`<…@…>`); this mailbox has a **living** link to a message with
  exactly that `headerMessageId` (database equality, then the same exact
  check as deletion); and that Message-ID is **nowhere else in the mailbox
  but its trash and spam**. One link stands for every copy of the message
  (sent to oneself: Inbox and Sent; a stale uid after a move or a UIDVALIDITY
  change; moved to a folder the import does not read), so a deleted copy
  alone is not enough.
  - The link's own `"<folder>:<uid>"` is looked at first: the same message
    there, nothing to do. A refused FETCH there only leaves this quick check
    without an answer.
  - Self-check: the candidate is known to be in the trash, so the header
    search must find it there; if it does not, that server's search cannot
    be trusted and the candidate is not marked.
  - Then the folders, asked of the server once per run (`LIST`, selectable
    ones only, no `\Noselect`): "All Mail" alone when the mailbox has a
    special-use `\All` folder (Gmail); otherwise every folder but the trash
    and spam (special-use `\Junk`, else a name that reads as spam). Each is
    asked by the deletion's rule (`SEARCH HEADER` picks candidates, the
    envelope must be exactly equal, `findNewestExactUid`). A folder that does
    not exist ("mailbox not found") holds nothing.
- On a doubt nothing is marked: a folder that will not open or whose search
  fails, on a living connection, leaves its candidates as they are and the
  run goes on (the cursor moves past them). A message the CRM could get no
  answer for is not marked, and is not asked about again until the cursor is
  reset (lost from the cache, or a new UIDVALIDITY). A connection that is no
  longer usable (imapflow then answers an empty fetch or a failed search,
  never taken for "not there") stops the run: nothing of that chunk is
  marked and the cursor stays before it.
- Marking: `wschatMailTrashExternalId` = `"<trash>:<uid>"` (the newest copy
  when the trash holds several); `wschatMailTrashLabels` = `['\Inbox']` for
  an incoming message and `[]` for an outgoing one (the labels it had are gone
  with the deletion), unless the link already keeps labels from an
  interrupted «И в почтовом ящике», which then stay; written without record
  events, and the link is soft-deleted through the repository as «Удалить»
  does. «Восстановить» then moves it back as usual: an incoming message lands
  in the inbox.
- Skipped: a trash message without a real Message-ID, one the CRM does not
  have, one whose link was already deleted in the CRM, one still present in
  another folder of the mailbox (spam aside).
- Put back in the mail app: the message gets a new uid, the import brings it
  as a new living link and it is back in the list. The same job then destroys
  this mailbox's deleted links whose message has a living link in this
  mailbox (the twins «Восстановить» destroys too), without asking the mail
  server; a lone deleted link stays.
- Not followed: a message deleted for good in the mail app (never through
  the trash, or the trash emptied before the next sync), and one moved to
  another folder: both stay in the CRM as they are.
- Writes: chunks of at most 100 rows, every one bound to this mailbox. A
  failure logs one line per part (twins, mailbox trash) without addresses or
  subjects; the job never throws and the import is unaffected.

### Gmail categories

Gmail's inbox tabs are not mutually exclusive (one thread can be both
«Несортированные» and «Оповещения»), and «Несортированные» is its own search
`category:primary`, not "everything else".

- Field `messageChannelMessageAssociation.wschatMailCategories` (ARRAY of
  text, nullable, no default; created by `enforce` like every field of the
  model): `null` not checked yet, `[]` checked and in no tab, otherwise the
  tabs it is in (`primary`, `promotions`, `social`, `updates`, `forums`).
  Until the field exists nothing reads or writes the column: the page and the
  job ask the workspace metadata cache, not the table.
- Job `WschatMailCategoriesJob` (messaging queue,
  `modules/messaging/wschat-mail-categories`), queued every time a mailbox
  finishes a sync (`markAsMessageSyncCompleted`, one line), deduplicated per
  mailbox while one waits or runs. It leaves at once
  unless the account is IMAP on `imap.gmail.com` / `imap.googlemail.com` (from
  the saved settings, without connecting). It takes up to 500 of the mailbox's
  unchecked messages (newest first; the rest wait for the next sync), and only
  then connects: per folder of those messages, five `X-GM-RAW
  category:<tab>` searches over their UID range, crossed with their UIDs, and
  the folder is written at once (no record events, at most 100 rows per
  update). A message found in no tab or with an unparsable id gets `[]`; so do
  the messages of a folder that no longer exists on the server (SELECT answers
  "mailbox not found"). A folder that cannot answer for now (another SELECT
  refusal, a search that fails on a live connection) is left `null` and the
  run goes on. No `X-GM-EXT-1`: nothing is written. A connection no longer
  usable, or any other error, stops the run; what was written stays and the
  rest stays `null` for the next one.
  Failures log one line without addresses; the job never throws, never touches
  the mailbox status, and the import is unaffected.
- Gmail over IMAP reads only "All Mail": on a server with `X-GM-EXT-1` the
  message list is built from the folder with special use `\All` alone (only
  if the import policy reads it; the person's choice is kept), because Gmail
  shows one message in INBOX, All Mail, Important… and one fetch saved it once
  per folder (182 records for 83 messages). Only when that is safe: a fetch
  where no processed folder has a cursor is a full sync, which deletes what
  other folders imported (and messages older than
  `MESSAGING_IMAP_IMPORT_SINCE_DAYS` would not come back). So All Mail alone
  is read when it has a cursor or no folder of the mailbox (selected or not)
  has one; while it has none and another folder does, the folders are read as before with one
  warning; All Mail gets its cursor on that sync. "All Mail" hidden in
  Gmail: as before, one warning.
- A list fetch over folders to read that could read none of them (each one
  "mailbox not found") fails as a temporary error instead of answering an
  empty mailbox, which would count as a full sync and delete every message
  (`drivers/imap/utils/assert-some-imap-folder-was-read.util.ts`). Other servers: unchanged
  (`drivers/imap/utils/keep-gmail-all-mail-folder.util.ts`).

`MESSAGING_IMAP_IMPORT_SINCE_DAYS` (server setting, number, default 0): the
first sync of an IMAP folder lists only messages of the last N days (IMAP
`SEARCH SINCE`, by the server's internal date); later syncs are unchanged.
"First" means nothing imported from that folder yet (no cursor or
`highestUid` 0), which also covers a full resync after a UIDVALIDITY change.
After such a first sync the cursor is the folder's highest UID, not the
highest one imported, so an old-dated message with a higher UID is never
imported later and an empty window does not make every cycle a first sync.
0 or unset imports the whole history, as upstream
(`imap-sync.service.ts`, `utils/get-imap-first-sync-since-date.util.ts`).

### Mail translator

WSChat translates, with the same translator as its chats, paid from the
company's AI balance; the CRM only asks. Server:
`core-modules/messaging/my-mail-translator.resolver.ts`,
`services/my-mail-translation.service.ts`, `services/wschat-translator-client.service.ts`,
`utils/{clean-text-for-translation,split-text-for-translation,translate-long-text,find-own-message}.util.ts`.
Same guard as the rest of «Почта»: the person's own session only. Arguments
are checked by `ResolverValidationPipe` (nothing validates globally; the list
and trash resolvers of «Почта» carry it too): `to` is two lowercase letters,
a draft at most 200 000 characters, its subject 2000.

```graphql
getMyMailTranslator: MyMailTranslator!
#   enabled, reason (WSChat's phrase, not shown), viewerLanguage, suggestedLanguages: [String!]!
#   (WSChat's clientLanguages without viewerLanguage), languages: [{ code, name }]
translateMyMailMessage(messageId: UUID!, to: String!, onlyStored: Boolean): MyMailTranslation
translateMyMailDraft(text: String!, subject: String, to: String!): MyMailTranslation!
# MyMailTranslation: language (of the original), to, text, subject, truncated, same
#   (text or subject null: already in `to` or absent, the page shows the original)
```

- WSChat side, `WSCHAT_AI_BASE_URL` and `WSCHAT_AI_API_KEY`: the base and key
  the AI catalogue uses, read as plain environment variables (neither is a
  declared config variable, which is what the catalogue's `{{…}}` falls back
  to). Either missing: no request at all, the translator is off. Every
  request carries `Authorization: Bearer <key>`, `X-WSChat-Workspace-Id` and
  `X-WSChat-Member-Email` (the signed-in user's address); the address is never
  taken from the page and nothing is followed on a redirect.
  - `GET {base}/translator` (10 s) → `enabled`, `reason`, `viewerLanguage`,
    `clientLanguages`, `catalog`. No answer, not 200 or not an object: off.
    Kept in the app cache 60 s per workspace and member (`module:messaging`,
    `wschat-mail-translator:<workspace>:<userWorkspace>`); the page asks once
    per load (Apollo cache-first). `enabled=false`: no buttons, `reason` is not
    shown.
  - `POST {base}/translate` (30 s per part, aborted at once when the operation
    stops) `{ text ≤ 4000, to }` →
    `{ language, to, translation }`, `translation` empty (or blank, taken the
    same way) when already in `to`.
    A 4xx with a `message` is a refusal shown to the person as it came
    (GraphQL `BAD_USER_INPUT`, `extensions.subCode = WSCHAT_TRANSLATOR_REFUSED`,
    the phrase in the error's `message`). The gateway's own 401/403/404 come
    OpenAI-shaped without `message`: the person reads «Не удалось перевести.»,
    the log gets the status and code only. A 200 that is not an object with a
    string `translation` is a failure; its body goes nowhere.
- Phrases: WSChat's refusals are its own Russian text, passed on as they are.
  The CRM's one, «Перевод занял слишком много времени — попробуйте ещё раз.»,
  is a Russian constant next to them (`my-mail-translator.constants.ts`), sent
  the same way. The page's own words (buttons, «Не удалось перевести.», no
  connection) are Lingui strings of the front; other server errors keep
  upstream's `userFriendlyMessage` descriptors, translated per user locale.
- Text: the raw text is cut at 120 000 characters first (a stored subject at
  2000, a draft's limit), never inside a surrogate pair; then the server
  cleans a copy, defusing exactly what WSChat's `app/Rules/PlainText.php`
  refuses (control characters but line breaks and tabs; invisible ones such
  as zero-width and bidi marks, plus soft hyphen; `data:<type>;base64,…`;
  runs of 120+ base64 characters outside `http(s)://` links in any case; `<`
  before `script`, `iframe`, `object`, `embed`, `img`, `svg` after any
  whitespace, line breaks included, turned into `‹`), folds blank lines and
  drops any lone half of a surrogate pair (PHP reads no JSON with one). Every
  pattern is linear; a test checks PlainText's own patterns on the result. Only that copy is translated. Nothing left:
  `same` without asking. The ceiling is 30 000 cleaned characters: beyond it
  (or past the raw cut) the beginning is translated, up to the last paragraph
  end in the second half of the ceiling, else a line end, else a sentence
  end, else a hard cut, and `truncated` says so.
- Parts of at most 2000 characters, cut at paragraphs, then lines, then
  sentences, a hard cut last (never inside a surrogate pair, a pair is taken
  whole even under a limit of one), neighbours packed back together; each part
  keeps the separator that followed it, so the joined result has the original
  layout. Subject and text share one pool: at most 3 requests at once per
  operation, order kept. A part without a letter is not sent; an empty
  `translation` keeps the part as it is. A part of 200+ characters refused with
  422 `translation_failed` is tried once more in pieces of half its length
  (pieces without a letter are not sent); any other refusal (a field validation
  422 without `code`, 402, 403), a shorter part or a second failure refuses the
  whole text, and from the first refusal no further part is sent and those
  already sent are aborted (the first error stays the answer). The whole
  operation has 50 s (nginx in front waits 60): then it is refused with the
  CRM's phrase above, nothing more is sent and running requests are aborted. `language`: of the first part
  WSChat named.
- `translateMyMailMessage`: the message must have a link in one of the
  caller's own mailboxes (as the list picks them; a link in «Корзина» counts,
  such mail can still be read), living message and thread; otherwise `null`.
  Text and subject are read from `message`, never taken from the page. A
  finished translation is kept in the app cache 30 days
  (`wschat-mail-translation:<workspace>:<message>:<to>`; only what was
  translated, the rest null; nothing at all when nothing went to WSChat) and
  served from there without WSChat, but only after the
  own-mailbox check; `onlyStored` never asks WSChat (`null` when nothing is
  stored). A refused or failed translation is not stored. With `onlyStored`
  false, `null` means only "not an own message"; every other outcome is an
  error.
- `translateMyMailDraft`: what is being written, nothing stored.
- Logs carry lengths, statuses, codes and ids, never text.
- Page, reading (`WschatMailTranslate` in place of the open message's body in
  `EmailThreadMessage.tsx`): «Перевести → <reader's language>» and a menu of
  every language (no menu without a list; a language missing from the list is
  named by its code); the result replaces the body («Тема: …» first when the
  subject changed), with «Показать оригинал» / «Показать перевод». Not shown
  when the translator is off, the message has no word (three letters in a row
  outside links and addresses, after the same cleaning; a message without text
  has none) or reads by its letters as the reader's language (WSChat's own rule
  for ru, ky, kk, en). The translation and the running request are kept for the
  tab per message, and so is having asked for the stored one: collapsing a
  message while it is translated does not let a second request go. The browser keeps `wschat.mail.translatedMessages` in
  `localStorage`: message id → language, the newest 300; opening such a
  message asks `onlyStored` and shows the stored translation at once, unless
  the person already has one or is asking for one; nothing stored any more
  removes the entry. Any other message costs no request on opening. A message
  outside the viewer's own mailboxes (a colleague's shared mail on a record
  page; `translateMyMailMessage` answers `null`) is translated as shown,
  through `translateMyMailDraft` with its text and subject: kept for the tab
  only, not on the server nor in `localStorage`. The person sees that text
  anyway. A restricted message has no panel (upstream shows «Not shared»
  instead of the body). The original language of every translation is kept
  per thread for the tab.
- Page, writing (`WschatMailTranslateBar` over the body in
  `EmailComposerFields.tsx`, reply and new message alike): «→ <language>» for
  the original language of the last message of this thread translated in the
  tab (highlighted; a new message has none), then `suggestedLanguages`, then
  «Другой язык» (an icon «▾» with that name and tooltip). One line, never
  wrapped, even in the side panel: the chips (full language name in their
  tooltip) and the «Переводим…» or «Перевод · <language>» label shrink with an
  ellipsis, the buttons at the end do not. Once a translation is in, that
  label and «Вернуть мой текст» take the chips' place; another language then
  comes from «▾». Notices get a line of their own below, only when there is
  one. A reply is the thread composer (`EmailThreadComposer` passes
  `threadId`); elsewhere, as a fallback, a subject matching `^\s*(re|fwd?)\s*:`
  in any case. A reply keeps its subject; a new message's subject is
  translated too.
  - The body (TipTap JSON) goes as plain text: blocks apart by an empty line,
    lists as lines, a link as «text (address)» (just the address when it is
    the text). Top-level blocks that are not text (picture, file, HTML block,
    divider, table…) are not translated and come back unchanged after the
    translated paragraphs, in their order. An insert without text inside a
    paragraph (variable, mention) stops it: «В тексте есть вставки, которые
    перевод не сохранит. Уберите их или переведите текст до вставки.» The
    translation becomes paragraphs of the editor's own document (an empty line
    starts one, a line break stays inside one).
  - The own text (the first document before any translation, its subject, the
    translation put in last, its language) lives inside the reply's own draft
    record, `EmailComposerDraft.wschatMailOriginal` under upstream's draft key
    (`EmailThreadComposer` passes it): every upstream update spreads the
    draft, the send mutation takes named fields only, send and cancel set the
    whole record to `null`, so the own text lives and goes exactly with the
    draft. Without a draft key (a draft from the server, a new message) it is
    kept in the panel only. «Перевод · <language>» and «Вернуть мой текст»
    stay until the text is restored, sent or dropped, after the person's edits
    and after a later failure, `same` or `truncated` too (those get a line of
    their own). Restoring always gives back the first own text, and the subject
    only when it is still the translated one. Another language translates from
    the own text again, unless the body (or the subject) was edited after the
    translation went in; the first own text is kept either way.
  - The text goes at most at the mutation's 200 000 characters and the
    subject at 2000; a cut one is handled as `truncated` (body left alone).
    A subject the person changed while the translation was on its way stays
    his; the body is still put in if it did not change.
  - A link split by formatting is one link with its address once. A text
    already in the language with a translated subject changes the subject
    only; an empty translation is a failure and leaves the body alone.
  - An answer is put in only if the panel is still open and the body is what
    was sent; otherwise nothing changes, and an open panel says «Текст
    изменился, пока шёл перевод — нажмите ещё раз.» A message sent meanwhile is
    never brought back. `truncated`: the body is left alone and the page says
    the text is too long.

## Sample action workflows

Starter layout version 4 (`services/wschat-bridge-sample-action-workflows.service.ts`,
manifests in `utils/build-sample-action-workflows.util.ts`): three workflows
that act in WSChat through an HTTP request step, created as DRAFTS (no trigger
is subscribed until the company activates one), named in `locale`:

| Sample | Trigger | Steps |
| --- | --- | --- |
| Missed call → "Call back" task in WSChat | `wschatCall` created, `status` MISSED, `wschatImported` false, has a person | find the person, `POST {url}/tasks` `{contact, title, key}` |
| Conversation closed successfully → message to the client | `wschatConversation` updated, watching `state` and `outcomeTone` only; `state` CLOSED, `outcomeTone` SUCCESS, `wschatImported` false, has a person | find the person, `POST {url}/messages` `{contact, text, channel: "last", key}` |
| Scheduled reminder to clients | cron `0 4 1 * *`: the 1st of each month at 04:00 in the SERVER's time zone (cron-parser without `tz`; 10:00 in Bishkek when the server runs on UTC) | find people (a placeholder condition that matches nobody, named "SET UP…", with the daily channel limits mentioned), loop, `POST {url}/messages` per person |

- `actions` (`{url, token}`) comes with `enforce` or creation. Without it the
  samples are not created and the layout stays at version 3, so the next call
  that brings it creates them. Their HTTP steps carry no token ("WSChat
  token"); samples made before that change still carry `Authorization`, which
  the stored token overrides when they run.
- `key` (WSChat ignores a key it saw in the last day): the triggering record's
  `id:updatedAt`, so a retried step does nothing twice and a new change of the
  same record acts again; the reminder uses the person's `id:updatedAt`. No
  run id is exposed to step variables. The missed-call task has no due date:
  step variables have no date arithmetic. No task type is set (`T_<id>` is
  per company).
- The missed-call sample listens to `created` only: an upsert that inserts
  carries no updated fields, and an updated trigger would fire on re-syncs.
- WSChat's own later updates of a closed conversation (last message, its
  reply to the sample's message) change neither `state` nor `outcomeTone`,
  so they start nothing; the samples only make HTTP calls and never update
  the record that started them; `wschatImported` excludes the history load.
- Once: after version 4 they are ordinary workflows of the workspace; the
  company edits, activates or deletes them and no call recreates or rewrites
  them. A run that stopped part-way skips samples already there by name.
- Who sees a token still written in old steps: reading workflows, their
  versions and runs needs the `WORKFLOWS` settings flag (resolvers'
  `AccessPolicyGuard`; the records API grants the workflow objects only with
  that flag, `compute-role-records-permissions.util.ts`; the AI chat's
  workflow tools likewise, `workflow-tool.provider.ts`), so only the company
  admin role and the service user; the AI chat's `get_workflow_current_version`
  returns step settings as they are.

## Workflows

Everything WSChat does lands in records, so companies build their own Twenty
workflows on them ("Record is created / updated" triggers on custom objects
work, also for writes made with an API key; a trigger can watch chosen fields
and carry a filter). Useful events:

- conversation created (a new dialog; `channel`, `isNewClient`);
- conversation updated, watching `lastMessageAt` (a new message; `lastMessageFrom`);
- conversation updated, watching `state`, filter `state = CLOSED` with
  `outcome` / `outcomeTone` / `closedBy`;
- call created, filter on `status` / `direction` / `channel`;
- task created, filter on `wschatAuthor` / `wschatType`; task updated watching `status`;
- person created.

**History load.** Add the condition `wschatImported = false` to every trigger
that must not react to history. WSChat sets `wschatImported = true` only on
records it loads in bulk during the first load of existing data and never
changes it afterwards. So later live updates of an imported record still carry
`true`: a workflow that should react to live changes of old records must filter
on the changed field (e.g. `state`), not on this flag. The field is NOT NULL
with default `false`, so other records read `false` (existing rows are filled
when the field is added).

How events are emitted (`twenty-orm/repository/workspace-repository.ts`,
`twenty-orm/utils/format-twenty-orm-event-to-database-batch-event.util.ts`):
an upsert that inserts emits `created` + `upserted`; one that updates emits
`updated` + `upserted`; an update that changes nothing emits no `updated` but
still emits `upserted`, so build on "created" / "updated", not on "created or
updated" (upserted), which fires on every repeated sync.

Workflows run with their application's role; records they create are stamped
`createdBy.source = WORKFLOW` (`record-crud/services/create-record.service.ts`).

Hazards: there is no silent mode, so without the `wschatImported` filter a bulk
load fires one run per matching record; and a workflow that updates a field its
own trigger watches re-triggers itself.

## Workflow repeats

A workflow started by a record event may be started again by its own changes,
directly or through other workflows. Each run keeps in `state.wschatRepeat` how
many times every workflow already ran in its chain. While a step executes, that
chain is held in `storage/wschat-workflow-chain.storage.ts`, so the record events
it causes carry it to the next start (`WorkflowTriggerJobData.wschatWorkflowChain`).

`utils/resolve-wschat-workflow-repeat.util.ts` compares the count with the
trigger's `settings.wschatRepeatLimit` (default 10, 0: never again). Past it no
run starts: one failed run is recorded and the chain ends. A start by a person, a
schedule or a webhook begins a new chain. The run's name starts with `#7 ↻ 3/10`,
its page says it in words.

Not followed: changes that come back from outside (HTTP step, WSChat, webhook)
and those an AI agent step makes, as its agent runs in a job of its own.

## WSChat token

The token lives in one `core.keyValuePair` row per workspace (type
`CONFIG_VARIABLE`, the workspace's id, key `WSCHAT_ACTIONS_TARGET`, value
`{url, token}`), written by `enforce` and creation when they bring `actions`,
only when it changed; `actions` absent leaves it. Workflow steps never hold
it, so it is not shown in the editor, to the AI chat or in exports.

At run time the workflow HTTP step (`http-request.workflow-action.ts`, an
upstream edit) asks `WschatBridgeActionsTargetService.authorizeRequest`:
when the resolved URL has the stored URL's origin and its path or a path
below it at a `/` boundary (parsed with `URL`: look-alike hosts, other ports
or schemes, user info and dot segments do not match), the stored token is
set as `Authorization: Bearer`, replacing any Authorization the step has, so
old steps keep working after a rotation and a copied token of another
workspace never reaches WSChat. Only the run's own workspace row is read.
Such a request follows no redirect (`maxRedirects: 0` through the tool
context and the egress request limits). The step log redacts
`Authorization` (`build-http-request-step-log.util.ts`), and a failed lookup
leaves other HTTP steps as they are. The editor's "Test" of an HTTP step
(`testHttpRequest`) gets no token, so WSChat refuses it: a test must not
write to a real client.

## AI chat: WSChat steps

The CRM's AI chat builds workflows that write to a client or create a task
in WSChat with one tool, `add_wschat_step` (`tools/add-wschat-step.tool.ts`),
instead of hand-made HTTP requests. It adds to a DRAFT version the samples'
steps: a loop when `forEachRecordOf` names a FIND_RECORDS step, "find the
client" unless the record is the person, then `POST {url}/messages` or
`/tasks` with no token, `key` = the HTTP step's id plus the record's
`id:updatedAt`. `{{person.<field>}}` (spaces allowed) in the text is the
client. Steps go after `parentStepId` (default: the only last step, or the
FIND_RECORDS step), before its only next step; an If/Else parent needs
`branchId`. The answer carries step ids only; no target stored yet: the tool
says WSChat has not passed its address. The same step twice (path and text)
is refused; a save whose cache refresh failed after commit counts as done.

- Records: a record `created`/`updated` trigger (`trigger.properties.after`),
  a MANUAL trigger on one record (`trigger.payload`), or the items of a
  FIND_RECORDS step for any trigger (CRON included). A daily schedule to an
  unchanged record repeats its `key` within WSChat's one-day window.
- Refused (`utils/plan-wschat-step.util.ts`): `upserted`/`deleted`;
  `updated` without watched `fields`; `created` on an object with
  `wschatImported` without `wschatImported IS false` (history arrives as
  inserts; an `updated` trigger with fields cannot fire on it, and imported
  records keep `true`, so it is not required there); a message on a
  conversation trigger that is `created` or watches `lastMessageAt` /
  `lastMessageFrom` without `lastMessageFrom IS ["CLIENT"]` (exactly that
  option; the step's own reply and conversations an employee or the robot
  starts would fire it); a message on `person.updated` watching
  `wschatLastContactAt` / `wschatLastChannel`; a task step on a task trigger
  (the WSChat task comes back as a CRM task); records with no single relation
  to a person. A guard filter counts only with `IS` and in AND groups up to
  the root (or with no groups), as `evaluateFilterConditions` reads them.
- Wiring: an upstream `@DefineTool` (category `WORKFLOW`, listed with the
  workflow tools), a provider of this module that `DefinedToolRegistryService`
  finds by discovery. Offered only with the `WORKFLOWS` flag and never to
  application tokens. Preloaded in the AI chat
  (`ai-chat-tool-names-to-preload.const.ts`), so its short description, which
  holds the rules, is in front of the model on every turn; the standard
  `workflow-building` skill is not edited, since skill rows of existing
  workspaces change only through an upgrade command.
- The description also tells the model how to pick a certain number or website
  (`source`, option values from `get_field_metadata`) and what `created` means
  for a conversation; it is in front of the model for any workflow. A record
  reaches the CRM 25-60 s after the first message, so `lastMessageFrom` may
  already be the robot: "a client started it" is `IS ["CLIENT","ROBOT"]`, and
  a new client is `isNewClient IS true`. The message guard above stays strict.
- The model sometimes escapes a list value twice (`[\"A\"]`); such a filter
  never matches. `stepFilterSchema` in twenty-shared refuses it, so the save
  fails with a message the model can act on.
- The CRM gets no message text: the description tells the model to say that
  no step can react to what a client wrote, and to leave the workflow a draft.

## Records API used by WSChat

WSChat reads and writes with its service key (`Authorization: Bearer <token>`).

- Upsert: `POST /rest/batch/people?upsert=true` (likewise
  `/rest/batch/opportunities`, `/rest/batch/tasks`, `/rest/batch/companies`,
  `/rest/batch/wschatConversations`, `/rest/batch/wschatCalls`). At most 200
  records per call (`QUERY_MAX_RECORDS`,
  `common-create-many-query-runner.service.ts`). A record matches an existing
  one by `id` or by any unique field, so by `wschatContactId` /
  `wschatLeadId` / `wschatTaskId` / `wschatConversationId` / `wschatCallId`
  (`get-conflicting-fields.util.ts`). REST paths use the object's plural name
  (`rest-api-base.handler.ts`, `idByNamePlural`).
- Upsert and the trash: matching also looks at soft-deleted records
  (`common-create-many-query-runner.service.ts`, `.withDeleted()`), because our
  unique indexes do not exclude deleted rows (`indexWhereClause: null`,
  `generate-index-for-flat-field-metadata.util.ts`; only a single-field index
  with `"deletedAt" IS NULL` would make matching skip them,
  `get-conflicting-fields.util.ts`). A matched record is updated with
  `deletedAt: null`: re-sending a record that someone put in the trash
  brings it back. WSChat must check `deletedAt` first if a deletion in the CRM
  should stick.
- Deleting (any object): `DELETE /rest/<plural>/<id>?soft_delete=true` moves
  the record to the trash; `DELETE /rest/<plural>?soft_delete=true&filter=…`
  does the same for many. Without `soft_delete=true` the request is a
  DESTROY (permanent), which the API role is refused with
  `403 PERMISSION_DENIED` (`rest-api-core.service.ts`, `delete`;
  `parse-soft-delete-rest-request.util.ts`: only the exact value `true`
  counts).
- Restore from the trash: `PATCH /rest/<plural>/<id>/restore`, or
  `PATCH /rest/<plural>/restore?filter=…` for many
  (`parse-core-path.utils.ts`, `rest-api-core.service.ts`, `restore`).
- Merge duplicates: `PATCH /rest/<plural>/merge` with body
  `{ "ids": ["<id>", ...], "conflictPriorityIndex": 0, "dryRun": false }`;
  the record at `conflictPriorityIndex` wins field conflicts, the others are
  merged into it and deleted (`rest-api-merge-many.handler.ts`,
  `common-merge-many-query-runner.service.ts`).
- Changes made in the CRM: `GET /rest/people?filter=updatedAt[gte]:"<ISO date>"&order_by=updatedAt[AscNullsFirst]`
  (filter syntax `field[op]:value`, conjunctions `and(...)`, `or(...)`,
  `not(...)`: `filter-parser-utils/`; order syntax `field[AscNullsFirst|AscNullsLast|DescNullsFirst|DescNullsLast]`:
  `parse-order-by-rest-request-common.util.ts`). Trashed records are
  returned only when the filter mentions `deletedAt`, e.g.
  `filter=deletedAt[gte]:"<ISO date>"` or `deletedAt[is]:NOT_NULL`
  (`common-query.parser.ts`, `applyDeletedAtToBuilder`; `is` takes `NULL` or
  `NOT_NULL`).
- Author stamp: records written by the key get
  `createdBy`/`updatedBy = { source: "API", name: "WSChat", workspaceMemberId: null }`
  (`build-created-by-from-api-key.util.ts`).
- Relations are written as `<field>Id`: a conversation's `personId`,
  `responsibleId` (a workspaceMember id), a call's `personId`, `answeredById`,
  `conversationId`.
- A task is linked to a person through a `taskTarget` record:
  `POST /rest/taskTargets` with `{ "taskId", "targetPersonId" }`
  (also `targetCompanyId`, `targetOpportunityId`). Standard task fields:
  `title` (TEXT), `bodyV2` (RICH_TEXT: `{ "markdown": "..." }`), `dueAt`
  (DATE_TIME), `status` (SELECT `TODO` / `IN_PROGRESS` / `DONE`),
  `assigneeId` (workspaceMember).
- Standard opportunity fields: `name` (TEXT), `amount` (CURRENCY
  `{ "amountMicros", "currencyCode" }`), `closeDate` (DATE_TIME), `stage`
  (SELECT `NEW` / `SCREENING` / `MEETING` / `PROPOSAL` / `CUSTOMER`, default
  `NEW`), `pointOfContactId` (person), `companyId` (company), `ownerId`
  (workspaceMember).
- Rate limits: `API_RATE_LIMITING_SHORT_TTL_IN_MS` / `_SHORT_LIMIT` (default
  100 per second) and `API_RATE_LIMITING_LONG_TTL_IN_MS` / `_LONG_LIMIT`
  (default 100 per minute).

## Record visibility

An ordinary employee sees in `wschatConversation` and `wschatCall` exactly what
WSChat shows him. Our own implementation; upstream's row-level permissions
(enterprise-licensed: predicates, access groups, record shares) are neither
used, imported nor switched on.

**Facts on records**, written only by WSChat's key (see "WSChat data model";
read-only in the UI, hidden from views by starter layout version 8):

- conversation: `wschatReady`, `wschatAssigneeId` (membership id or null),
  `wschatHandoffId` (set only while unassigned and handed by the robot),
  `wschatQueueId`, `wschatQueueOpen` (open and unassigned and ready),
  `wschatGroupKey` (`"<queueId>:<waha|telegram|waba>"` for group and channel
  chats, else null), `wschatContactKey` (WSChat contact id);
- call: `wschatViewerIds` (who answered, call segments, the linked
  conversation's assignee), `wschatOpenToAll` (unanswered, no segment member).

Indexes (`services/wschat-bridge-visibility-indexes.service.ts`, part of the
data model, fixed universal identifiers, built inside the call): BTREE on the
assignee, handoff, queue and group key of conversations, GIN on
`wschatViewerIds`. They are workspace custom indexes (5 of upstream's 10 per
object). A failure is only logged; the next `enforce` tries again. Created ones
are listed in `dataModelCreated` as `<object>.<field>:index`.

### `PUT /wschat-bridge/workspaces/:workspaceId/member-access` → `200`

Body: the whole current list, `[{ "email", "access" }]` (`{ "members": [...] }`
is accepted too):

```json
[{ "email": "anna@acme.kg", "access": { "membershipId": "…", "conversationsAllowed": true, "callsAllowed": true, "seesAll": false, "queueIds": ["…"], "groupKeys": ["…:waha"], "groupWhitelist": null } }]
```

- `membershipId`: non-empty opaque string; ids and keys at most 200 characters,
  lists at most 5000 items. `groupWhitelist` is required: `null` = no
  whitelist, `[]` = no group chat. `callsAllowed` may be left out (older
  WSChat): stored as `false`. Unknown keys are dropped.
- E-mails are matched (trimmed, any case) to this workspace's current members;
  others are counted as `unmatched`. The same e-mail twice: `400 INVALID_INPUT`,
  nothing written. `404 WORKSPACE_NOT_FOUND`, `409 WORKSPACE_NOT_READY` as usual.
- Replace semantics, one transaction: every row of this workspace is deleted
  and the new set inserted, so a member left out loses his row (sees nothing).
  Other workspaces are not touched. Response
  `{ "stored": 12, "removed": 1, "unmatched": 0 }`; the log line carries the
  same counts only.

Storage: one `core.keyValuePair` row per (workspace, CRM user), type
`CONFIG_VARIABLE`, key `WSCHAT_MEMBER_ACCESS`, `userId` set, no application,
never on `workspaceMember` (members can edit their own member record). Rows go
with the workspace or the user (cascade). Each employee's value (or its
absence) is cached in Redis on its own key (`engine:workspace`,
`wschat-bridge:member-access:<workspace>:<user>`, 60 s); a write drops the keys
of everyone it stored or removed, so every server and worker process sees it,
and a read that raced the write is stale for one TTL at most. A stored value of
another shape counts as no row.

### Who is filtered

`services/wschat-record-visibility.service.ts`, decided once per auth context
(one per request) from `WorkspaceOrmManager.loadWorkspaceContext`:

- filtered: a signed-in user of the workspace (also through an OAuth app such as
  an MCP assistant, the AI chat, or impersonation: the context is the user's)
  unless one of his roles is on the allow-list; a pending-activation user;
- allow-list (not filtered): the standard Admin role (held by the service
  user) and our Company admin role, by universal identifier. Every other role is
  filtered, upstream's Member and any custom role reading every record alike;
- never filtered: API keys (WSChat's service key and company keys), applications
  without a user (workflows, logic functions, agents running on their own), the
  system, and repositories without permission checks (system work);
- a workspace without our two objects: nothing to filter.

A filtered member without a row sees nothing of the two objects. The lookup
never throws: if the roles or the row cannot be read (Redis or database down),
he counts as having no row, so the two objects and the rows pointing at them are
hidden and every other object is queried as usual.

### The rule (member M)

- conversation: `wschatReady` AND `M.conversationsAllowed` AND
  (`wschatGroupKey IS NULL` OR (`wschatGroupKey = ANY(M.groupKeys)` AND
  (`M.groupWhitelist IS NULL` OR `wschatContactKey = ANY(M.groupWhitelist)`)))
  AND (`M.seesAll` OR `wschatAssigneeId = M.membershipId` OR
  `wschatHandoffId = M.membershipId` OR (`wschatQueueOpen` AND
  `wschatQueueId = ANY(M.queueIds)`)). Being allowed into a group chat is an
  extra condition, never another way in.
- call: `M.callsAllowed` AND (`M.seesAll` OR `wschatOpenToAll` OR
  `wschatViewerIds @> ARRAY[M.membershipId]`, the form the GIN index serves).
- any other object with a many-to-one relation to a conversation or a call
  (timeline activities, note and task targets, attachments, chat thread
  targets, …, found from the data model, not listed): a row shows only while
  each such foreign key is null or points at a visible record. A call's own
  `conversation` relation does not hide the call (it keeps its rule; the joined
  conversation reads as empty).
- NULL facts never match; a table missing a fact column (data model not
  completed) shows nothing.

One expression (`utils/wschat-visibility-expression.util.ts`) is rendered to
SQL (bound parameters, `IS TRUE`, `= ANY(...)`, `@>`, no negation) and evaluated
in memory for realtime events, so both agree (truth tables in
`build-wschat-visibility-rules.util.spec.ts`).

### Where it is enforced

All hook points are in AGPL files; WSCHAT.md lists every edit.

- Reads: `WorkspaceRepository.applyRowLevelPermissionPredicateForAlias`
  (`twenty-orm/repository/workspace-repository.ts`), where upstream adds its own
  read and write conditions per alias, for the main table and every joined or
  EXISTS-filtered relation. One call to `buildWschatRecordVisibilityCondition`
  adds ours (main alias: row access condition; joined alias: join condition).
  The visibility comes through the ORM context (`orm-workspace-context.storage.ts`,
  `workspace-internal-context.interface.ts`, `workspace-data-source.service.ts`,
  resolved in `workspace-orm.manager.ts`).
- Writes of our objects: `WorkspaceRepository.validateWriteIsPermitted`, which
  every insert, update, batch update, upsert, save, merge, soft delete, restore
  and destroy passes, calls `assertWschatWriteIsAllowed`: conversations and calls
  are read-only for a filtered employee (WSChat owns them, facts and sync keys
  such as `wschatUrl` or `wschatConversationId` included), `PERMISSION_DENIED`
  before any statement runs.
- Writes of linked rows: on insert (with upstream's created-records check) and
  on update (`validateRLSPredicatesForUpdatedRecords`), `assertWschatLinkTargetsAreVisible`
  reads the conversations and calls a row would point at through the employee's
  own repositories; a hidden one fails like an id that does not exist (the ORM's
  `INVALID_INPUT` with the foreign-key message), so a note target, task target,
  attachment or any other row cannot be filed under a hidden record.
- Merging people (`common-merge-many-query-runner.service.ts`,
  `mergeRelatedRecordsIntoPriorityRecord`): conversations and calls of the
  records merged away move to the kept one only when the employee sees all of them,
  through the system repository (they are read-only for him); otherwise the
  merge is refused with «Объединить нельзя: у этих записей есть обращения или
  звонки, которые вам не видны. Попросите администратора.» (English for a member
  with another locale). Nothing is left stranded on a deleted record.
- Record timelines by name and id (`getTimelineThreadsFromObjectRecord`,
  `getTimelineCalendarEventsFromObjectRecord`, their search and channel
  variants): `RelatedPersonIdsService.getRelatedPersonIds` walks relations with
  system rights, so it first asks the employee's own repository
  (`isWschatRecordReadable`); a hidden conversation or call yields no person,
  exactly what a missing id yields. Attaching an AI chat to a record already
  reads the record through the member's repository (upstream).
- Realtime: `ObjectRecordEventPublisher.processObjectRecordStreamEvents`
  (`subscriptions/object-record-event/object-record-event-publisher.ts`).
  `WschatRecordEventVisibilityService` runs first, on the full event records,
  then upstream's own filter strips what the role cannot read; a fact or link
  missing from a record counts as hidden. Our objects are judged in memory (the
  state after the change, or the last one for a deletion); other objects by
  reading their targets through the subscriber's own repositories. Every
  subscriber gets his own copies of the records, so relations upstream attaches
  for one stream never reach another. A subscriber that cannot be resolved gets
  none of them. The links of an object are read once per object version; if its
  table shape cannot be built, its events are withheld only when it has a
  many-to-one relation to our objects, and every other stream and object goes on.

Paths covered through the read hook (specs in `__tests__/`): lists, views,
boards and calendars; counts, aggregates, group-by (also its ranked subquery)
and dashboards; find one by id; mutations by id or by filter of linked rows;
nested relations (person page lists, a call's conversation, relation counts,
the lateral per-parent limit); relation filters and sorts; global search and
record pickers; CSV export (runs the find runner as the requester); AI chat and
MCP record tools (the common runners as the user); timeline activities and the
other related rows.

Agent chat channels: `enforce` and creation switch `canAccessAllAgentChatChannels`
off on the standard Member role (`WschatBridgeRolesService.closeMemberAgentChatChannels`),
so members do not read the AI chats admins share; reported as `memberRoleFixed`.
It runs after the data model and never fails the call (a failure is logged by
type and reported as `false`; the next `enforce` tries again).

Cost for a filtered employee: one Redis read of his own entry per request (on a
miss, one indexed `core.keyValuePair` read) and an in-memory role lookup; no
extra SQL statement on reads, only conditions on the existing ones (the
linked-row check is a primary-key EXISTS). Writing a linked row adds one
`SELECT id` per target object. Realtime: our objects are judged in memory;
events of a linked object pointing at a conversation or call add one
`SELECT id` per target object for that subscriber. For anyone not filtered the
ORM path is unchanged: `resolve` returns before any I/O for API keys,
applications and the system, after an in-memory lookup for a workspace without
our objects or an allow-listed role, and every repository hook returns at once
without a visibility.

Not covered by design: an upsert of a hidden record's unique key by a member
fails as a duplicate, so it reveals that the key exists; a realtime update that
moves a record out of an employee's sight is not delivered to him, so an open
list keeps the old row until it reloads; a note or task whose only target is a
hidden record, and mentions of one, stay visible as they are (the note or task
itself is not WSChat's); the facts are hidden from views but still listed in
field pickers and filters (this version's front hides only a few named system
fields, and a system field could not be relabelled by `enforce`); workflows and
API keys read and write everything (they are not employees).

## Server settings this design relies on

- `AUTH_PASSWORD_ENABLED=false`: a workspace admin cannot switch password
  sign-in back on (`updateWorkspaceById` refuses it). Bridge login links are
  not affected; the token exchange does not read it.
- `IS_EMAIL_VERIFICATION_REQUIRED=false`: closes the invitation +
  verify-e-mail join path (`verifyEmailAndGetLoginToken`).
- `AUTH_GOOGLE_ENABLED` / `AUTH_MICROSOFT_ENABLED` off.
- No enterprise key (SSO and other enterprise features stay off).
- `OUTBOUND_HTTP_ALLOWED_INTERNAL_HOSTS` empty and never
  `OUTBOUND_HTTP_SAFE_MODE_ENABLED=false`: webhooks, the HTTP tool and IMAP
  hosts go through the SSRF-safe client.
- `NODE_ENV=production`, so `LOGIC_FUNCTION_TYPE` and `CODE_INTERPRETER_TYPE`
  default to disabled.
- The `logger` e-mail driver writes full e-mail bodies (login and verification
  links included) to the server log; use a real driver or treat the log as
  secret.

## AI through WSChat

AI inside each CRM workspace is served by WSChat through an OpenAI-compatible
endpoint. Two small upstream edits (listed in `WSCHAT.md`) make that endpoint
able to meter and bill per company:

- Every model call carries attribution headers, built next to the telemetry
  options in `build-ai-telemetry.util.ts`; other providers simply ignore them:
  - `X-WSChat-Feature`: always; which Twenty feature calls.
  - `X-WSChat-Workspace-Id`: the company's workspace, when known.
  - `X-WSChat-User-Workspace-Id`: the member's membership, when known.
  - `X-WSChat-Agent-Id`: the AI agent, when an agent runs.
- Feature values: `ai-chat-stream`, `ai-chat-workspace-setup-stream`,
  `agent-execution`, `agent-structured-output`, `agent-title-generation`,
  `repair-tool-call`, `ai-generate-text`.
- openai-compatible providers are built with `includeUsage: true`, so streamed
  answers end with a usage chunk.

Chat mode. Settings → AI → Models picks a tier per use, kept on
`core.workspace`: `aiChatModelTier` for the AI chat, `aiAgentModelTier` for
agents; upstream's default for both is `fast`. The chat sends
`default-<tier>-model` and the registry resolves it through
`AI_MODELS_DEFAULT_<TIER>` (an empty tier borrows the nearest one, the cheaper
side first); with "Choose automatically" off, a pinned model of
`aiModelIdByTier` goes first. A member's own pick in the chat composer
(browser storage) beats the workspace tier.
A new bridge workspace gets `aiChatModelTier = smart` once, at creation (owner,
02.12.2026: on Fast the chat miscounted reports and failed to build a
dashboard). It is not one of the owned settings: `enforce` never resets it, so
a company admin (who has the AI settings permission) may switch modes freely.
Agents keep upstream's default.

Server settings:

- `AI_CATALOG_STORAGE_PATH`, e.g. `config/ai-catalog.json`: a catalogue file in
  the configured storage. With `STORAGE_TYPE=local` it is read from
  `<STORAGE_LOCAL_PATH>/<path>`; in the image the default local path is
  `/app/packages/twenty-server/.local-storage`, so with our compose mount the
  file lives at `/srv/data/twenty/storage/config/ai-catalog.json` on the host.
  It is read once, when each server or worker process starts
  (`DefaultAiCatalogService.onModuleInit`), so changes need a restart. It
  replaces the built-in provider list, and a file that cannot be read leaves
  NO providers at all (no fallback to the built-in list). Providers from this
  catalogue are not "custom providers": the 25-seat rule without an enterprise
  key (`CustomAiProviderAccessService`, `MAX_SEATS_WITHOUT_ENTERPRISE_KEY`)
  only drops entries coming from `AI_PROVIDERS`
  (`ProviderConfigService.getResolvedProviders`, `includeCustomProviders`).
  In `apiKey`, `baseUrl`, `accessKeyId`, `secretAccessKey` a whole value of
  the form `{{NAME}}` is replaced by the config variable `NAME`, or by the
  plain environment variable `NAME` if it is not a declared one. A provider
  without an API key counts as not configured and serves nothing.
- `AI_MODELS_DEFAULT_FAST`, `AI_MODELS_DEFAULT_SMART` (and the other
  `AI_MODELS_DEFAULT_*` tiers): model ids as `provider/model`, e.g.
  `["wschat/wschat-fast"]`.
- `AI_SIGNED_FILE_URLS_ENABLED=false`: files go to the endpoint as bytes, not
  as links to this server.
- Leave `AI_USER_CREDITS_LIMIT` unset: credits are WSChat's balance, checked
  by the endpoint itself.

Minimal catalogue for one provider:

```json
{
  "wschat": {
    "npm": "@ai-sdk/openai-compatible",
    "name": "wschat",
    "label": "WSChat",
    "baseUrl": "{{WSCHAT_AI_BASE_URL}}",
    "apiKey": "{{WSCHAT_AI_API_KEY}}",
    "models": [
      { "name": "wschat-fast", "label": "WSChat Fast" },
      { "name": "wschat-smart", "label": "WSChat Smart" }
    ]
  }
}
```


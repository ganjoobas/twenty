import { type AccessPolicy } from 'src/engine/guards/types/access-policy.type';

// Only the person himself: keys, apps, assistants and impersonation get nothing from «Почта»
export const OWN_USER_SESSION_ACCESS_POLICY: AccessPolicy = {
  authPrincipals: {
    userSession: {
      standard: true,
      impersonated: false,
      playground: true,
      workspaceAgnostic: false,
    },
    apiKey: false,
    oauthClient: false,
    application: false,
  },
  requiredPermissionFlags: [],
};

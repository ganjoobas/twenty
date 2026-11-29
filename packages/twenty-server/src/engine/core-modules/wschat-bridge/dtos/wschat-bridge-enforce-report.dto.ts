export class WschatBridgeEnforceReportDTO {
  // State after this call; applied first, before every other step
  assistantsEnabled: boolean;

  // While off: assistant grants revoked by this call (their tokens stop at once)
  assistantAuthorizationsRevoked: number;

  serviceUserAdded: boolean;

  adminRoleCreated: boolean;

  // Label, role switches or settings flags had drifted and were re-applied
  adminRoleFlagsFixed: boolean;

  // The standard Member role could read every AI chat channel; switched off by this call
  memberRoleFixed: boolean;

  // Humans moved from the standard Admin role to the company-admin role
  convertedAdmins: number;

  // Humans on a role that is neither company admin nor Member; left as they are
  unexpectedRoles: number;

  settingsFixed: string[];

  invitationsDeleted: number;

  approvedDomainsDeleted: number;

  // Stored iframe camera/microphone grants; reported only, upstream has no service method to clear them
  iframeMediaPermissions: number;

  // Active keys without the API role, revoked: keys are issued only through the bridge
  foreignApiKeysRevoked: number;

  // Active keys holding the API role
  activeApiKeys: number;

  // WSChat's own key (name "WSChat") exists and is not revoked
  serviceKeyActive: boolean;

  // Reported only; nothing is deleted
  webhooks: number;

  // WSChat's actions endpoint is stored for the AI chat's WSChat steps (the value is never reported)
  actionsTargetStored: boolean;

  // SSO lives in enterprise-licensed files the bridge does not import
  sso: 'not checked';

  // WSChat objects ("wschatCall") and fields ("person.wschatPhones") created by this run
  dataModelCreated: string[];

  // Ours, but deactivated or labelled other than the requested locale: reactivated / relabelled
  dataModelRepaired: string[];

  // Same name but not ours or another shape, or its object is missing: left untouched
  dataModelConflicts: string[];

  // Nothing of the model is missing or blocked after this call; repeat enforce until true before writing records
  dataModelReady: boolean;

  // Starter views created by this call ("task.byType"); once per layout version
  starterLayoutCreated: string[];

  // Standard option lists whose shipped English labels were translated ("task.status")
  starterLayoutRelabelled: string[];

  // Existing factory items changed: main views ("wschatCall.index"), sample workflows switched off ("workflow.quickLead")
  starterLayoutChanged: string[];

  // Factory items left alone because the company already changed them
  starterLayoutSkipped: string[];

  // Starter layout steps that failed (name: reason); the next enforce retries them
  starterLayoutFailed: string[];

  // Highest starter layout version applied to the workspace
  starterLayoutVersion: number;
}

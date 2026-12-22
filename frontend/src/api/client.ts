import type { components } from "./schema";
import { abortable, abortReason } from "./abortable";
import { clearPersonalBookingsOfflineData, notifyOtherClientsOfSessionChange, withoutEndedAccess } from "../offlineBookings";
import { warnAbout } from "./failureWarning";

export type SessionStatus = components["schemas"]["SessionStatus"];
export type RegistrationRequest = components["schemas"]["RegistrationRequest"];
export type ClubConfig = components["schemas"]["ClubConfig"];
export type AdminClubConfig = components["schemas"]["AdminClubConfig"];
export type ClubConfigRequest = components["schemas"]["ClubConfigRequest"];
export type Impact = components["schemas"]["Impact"];
export type RuleSet = components["schemas"]["RuleSet"];
export type RuleSetRequest = components["schemas"]["RuleSetRequest"];
export type RuleType = components["schemas"]["RuleType"];
export type RuleTypeConfiguration = components["schemas"]["RuleTypeConfiguration"];
export type RuleParameter = components["schemas"]["RuleParameter"];
export type RuleDefinition = components["schemas"]["RuleDefinition"];
export type AdminCourt = components["schemas"]["Court"];
export type CourtRequest = components["schemas"]["CourtRequest"];
export type AccessGrantOverview = components["schemas"]["AccessGrantOverview"];
export type AdminAccessGrant = components["schemas"]["AdminAccessGrant"];
export type AdminAccessGrantStatus = components["schemas"]["AdminAccessGrantStatus"];
export type AccessControlProbeOutcome = components["schemas"]["AccessControlProbeOutcome"];
export type AccessPoint = components["schemas"]["AccessPoint"];
export type AccessPointRequest = components["schemas"]["AccessPointRequest"];
export type AccessControlGroups = components["schemas"]["AccessControlGroups"];
export type AccessControlCheck = components["schemas"]["AccessControlCheck"];
export type AccessControlCheckResult = components["schemas"]["AccessControlCheckResult"];
export type AccessControlCheckOutcome = components["schemas"]["AccessControlCheckOutcome"];
export type OpeningHours = components["schemas"]["OpeningHours"];
export type OpeningWeek = components["schemas"]["OpeningWeek"];
export type OpeningPeriod = components["schemas"]["OpeningPeriod"];
export type CourtClosure = components["schemas"]["CourtClosure"];
export type CreateOpeningPeriodRequest = components["schemas"]["CreateOpeningPeriodRequest"];
export type PublicCourtClosure = components["schemas"]["PublicCourtClosure"];
export type CreateCourtClosureRequest = components["schemas"]["CreateCourtClosureRequest"];
export type OpeningPeriodImpactRequest = components["schemas"]["OpeningPeriodImpactRequest"];
export type CourtClosureImpactRequest = components["schemas"]["CourtClosureImpactRequest"];
export type DayOfWeek = components["schemas"]["DayOfWeek"];
export type BookingCard = components["schemas"]["BookingCard"];
export type BookingCardRequest = components["schemas"]["BookingCardRequest"];
export type OccupancyKeyStatus = components["schemas"]["OccupancyKeyStatus"];
export type IssuedOccupancyKey = components["schemas"]["IssuedOccupancyKey"];
export type Role = components["schemas"]["Role"];
export type RosterEntry = components["schemas"]["RosterEntry"];
export type RosterPage = components["schemas"]["RosterPage"];
export type RosterSortField = components["schemas"]["RosterSortField"];
export type RosterSortDirection = components["schemas"]["RosterSortDirection"];
export type CredentialState = components["schemas"]["CredentialState"];
export type AuditEntry = components["schemas"]["AuditEntry"];
export type AuditPage = components["schemas"]["AuditPage"];
export type AuditSearch = {
  query?: string;
  eventType?: string;
  subjectId?: string;
  from?: string;
  to?: string;
  cursor?: string;
  limit?: number;
};
export type OperationalLogEntry = components["schemas"]["OperationalLogEntry"];
export type OperationalLogPage = components["schemas"]["OperationalLogPage"];
export type OperationalLogSearchRequest = components["schemas"]["OperationalLogSearchRequest"];
export type OperatorHealth = components["schemas"]["OperatorHealth"];
export type OperatorCheckState = components["schemas"]["OperatorCheckState"];
export type OperatorCheckReason = components["schemas"]["OperatorCheckReason"];
export type MessageEntry = components["schemas"]["MessageEntry"];
export type MessagePage = components["schemas"]["MessagePage"];
export type MessageState = components["schemas"]["MessageState"];
export type MessageKind = components["schemas"]["MessageKind"];
export type MessageTemplate = components["schemas"]["MessageTemplate"];
export type MessageTemplateLanguage = components["schemas"]["MessageTemplateLanguage"];
export type MessageTemplateText = components["schemas"]["MessageTemplateText"];
export type MessageChoice = components["schemas"]["MessageChoice"];
export type MessageChannel = components["schemas"]["MessageChannel"];
export type MessageChannelChoice = components["schemas"]["MessageChannelChoice"];
export type Notification = components["schemas"]["Notification"];
export type NotificationPage = components["schemas"]["NotificationPage"];
export type WebAuthnCreationOptions = components["schemas"]["WebAuthnCreationOptions"];
export type WebAuthnRequestOptions = components["schemas"]["WebAuthnRequestOptions"];
export type WebAuthnRegistrationCredential = components["schemas"]["WebAuthnRegistrationCredential"];
export type WebAuthnAssertionCredential = components["schemas"]["WebAuthnAssertionCredential"];
export type MfaAdministrativeStatus = components["schemas"]["MfaAdministrativeStatus"];
export type MfaStatus = components["schemas"]["MfaStatus"];
export type TotpEnrollment = components["schemas"]["TotpEnrollment"];
export type MfaRecoveryCodeSet = components["schemas"]["MfaRecoveryCodeSet"];
export type AccountSession = components["schemas"]["AccountSession"];
export type PersonRequest = components["schemas"]["PersonRequest"];
export type MembershipRequest = components["schemas"]["MembershipRequest"];
export type MembershipPeriod = components["schemas"]["MembershipPeriod"];
export type MembershipPeriodRequest = components["schemas"]["MembershipPeriodRequest"];
export type MembershipType = components["schemas"]["MembershipType"];
export type GuardianGrant = components["schemas"]["GuardianGrant"];
export type GuardianRelationship = components["schemas"]["GuardianRelationship"];
export type GuardianRelationshipRequest = components["schemas"]["GuardianRelationshipRequest"];
export type GuardianRelationshipChange = components["schemas"]["GuardianRelationshipChange"];
export type Dependant = components["schemas"]["Dependant"];
export type MembershipTypeRequest = components["schemas"]["MembershipTypeRequest"];
export type ImportSource = components["schemas"]["ImportSource"];
export type ImportSourceRequest = components["schemas"]["ImportSourceRequest"];
export type CanonicalField = components["schemas"]["CanonicalField"];
export type SnapshotMode = components["schemas"]["SnapshotMode"];
export type ImportChangeKind = components["schemas"]["ImportChangeKind"];
export type ImportPersonChange = components["schemas"]["ImportPersonChange"];
export type ImportRowError = components["schemas"]["ImportRowError"];
export type ImportPossibleDuplicate = components["schemas"]["ImportPossibleDuplicate"];
export type ImportRemovalCounts = components["schemas"]["ImportRemovalCounts"];
export type ImportPreview = components["schemas"]["ImportPreview"];
export type ImportRun = components["schemas"]["ImportRun"];
export type ExternalReference = components["schemas"]["ExternalReference"];
export type ExternalReferencePage = components["schemas"]["ExternalReferencePage"];
export type ExternalReferenceRequest = components["schemas"]["ExternalReferenceRequest"];
export type AccountRequest = components["schemas"]["AccountRequest"];
export type SubjectAccessExport = components["schemas"]["SubjectAccessExport"];
export type FacilityUtilisation = components["schemas"]["FacilityUtilisation"];
export type UsageReport = components["schemas"]["UsageReport"];
export type GuestFeeReport = components["schemas"]["GuestFeeReport"];
export type GuestFeeMember = components["schemas"]["GuestFeeMember"];
export type CreditEntry = components["schemas"]["CreditEntry"];
export type CreditEntryKind = components["schemas"]["CreditEntryKind"];
export type CreditEntryRequest = components["schemas"]["CreditEntryRequest"];
export type CreditEntryRequestKind = components["schemas"]["CreditEntryRequestKind"];
export type CreditHolder = components["schemas"]["CreditHolder"];
export type CreditLedgerPage = components["schemas"]["CreditLedgerPage"];
export type PayPalEnvironment = components["schemas"]["PayPalEnvironment"];
export type PayPalSettings = components["schemas"]["PayPalSettings"];
export type PayPalSettingsRequest = components["schemas"]["PayPalSettingsRequest"];
export type PayPalConnectionCheckResult = components["schemas"]["PayPalConnectionCheckResult"];
export type PayPalAvailability = components["schemas"]["PayPalAvailability"];
export type PayPalOrder = components["schemas"]["PayPalOrder"];
export type PayPalRefund = components["schemas"]["PayPalRefund"];
export type PayPalRefundOption = components["schemas"]["PayPalRefundOption"];
export type PayPalRefundOptions = components["schemas"]["PayPalRefundOptions"];
export type PayPalRefundStatus = components["schemas"]["PayPalRefundStatus"];
export type PayPalCapture = components["schemas"]["PayPalCapture"];
export type PayPalCaptureOutcome = components["schemas"]["PayPalCaptureOutcome"];
export type RetentionCategory = components["schemas"]["RetentionCategory"];
export type RetentionPolicy = components["schemas"]["RetentionPolicy"];
export type RetentionPreview = components["schemas"]["RetentionPreview"];
export type RetentionBlockReason = components["schemas"]["RetentionBlockReason"];
export type RetentionRun = components["schemas"]["RetentionRun"];
export type CourtUtilisation = components["schemas"]["CourtUtilisation"];
export type StatisticsPeriodQuery = { from: string; to: string };
export type StatisticsRange = components["schemas"]["StatisticsRange"];
export type UtilisationStatistics = components["schemas"]["UtilisationStatistics"];
export type BookingStatistics = components["schemas"]["BookingStatistics"];
export type MemberStatistics = components["schemas"]["MemberStatistics"];
export type MessageStatistics = components["schemas"]["MessageStatistics"];
export type SourceOffer = components["schemas"]["SourceOffer"];
export type Problem = components["schemas"]["Problem"];
export type PublicCourt = components["schemas"]["PublicCourt"];
export type Allocation = components["schemas"]["Allocation"];
export type BookingGrid = components["schemas"]["BookingGrid"];
export type PublicBookingCard = components["schemas"]["PublicBookingCard"];
export type BookingCardLegendEntry = components["schemas"]["BookingCardLegendEntry"];
export type SeriesRuleRequest = components["schemas"]["SeriesRuleRequest"];
export type CreateSeriesRequest = components["schemas"]["CreateSeriesRequest"];
export type SeriesPreview = components["schemas"]["SeriesPreview"];
export type SeriesCreated = components["schemas"]["SeriesCreated"];
export type Occurrence = components["schemas"]["Occurrence"];
export type PublicParticipantCard = components["schemas"]["PublicParticipantCard"];
export type ParticipantCard = components["schemas"]["ParticipantCard"];
export type ParticipantCardRequest = components["schemas"]["ParticipantCardRequest"];
export type PublicParticipantMember = components["schemas"]["PublicParticipantMember"];
export type CreateBookingRequest = components["schemas"]["CreateBookingRequest"];
export type BookingCreated = components["schemas"]["BookingCreated"];
export type BookingEligibility = components["schemas"]["BookingEligibility"];
export type BookingHours = components["schemas"]["BookingHours"];
export type PersonalBooking = components["schemas"]["PersonalBooking"];
export type AccessGrant = components["schemas"]["AccessGrant"];
export type AccessCode = components["schemas"]["AccessCode"];
export type DoorCode = components["schemas"]["DoorCode"];
export type EmergencyAccess = components["schemas"]["EmergencyAccess"];
export type PersonalBookingPage = components["schemas"]["PersonalBookingPage"];
export type PersonalBookingView = components["schemas"]["PersonalBookingView"];
export type Participation = components["schemas"]["Participation"];
export type ParticipationPage = components["schemas"]["ParticipationPage"];
export type ManagedAppointment = components["schemas"]["ManagedAppointment"];
export type ManagedAppointmentPage = components["schemas"]["ManagedAppointmentPage"];
export type ManagedSeriesFacts = components["schemas"]["ManagedSeriesFacts"];
export type ManagedAppointmentDetail = components["schemas"]["ManagedAppointmentDetail"];
export type AttendanceOutcome = components["schemas"]["AttendanceOutcome"];
export type AttendancePolicy = components["schemas"]["AttendancePolicy"];
export type CheckIn = components["schemas"]["CheckIn"];
export type DoorHold = components["schemas"]["DoorHold"];
export type NoShow = components["schemas"]["NoShow"];
export type NoShowsLifted = components["schemas"]["NoShowsLifted"];
export type ManagedAppointmentView = components["schemas"]["ManagedAppointmentView"];
export type CancelScope = components["schemas"]["CancelScope"];
export type CancellationReason = components["schemas"]["CancellationReason"];
export type MoveRequest = components["schemas"]["MoveRequest"];
export type CorrectableBooking = components["schemas"]["CorrectableBooking"];
export type BookingCorrection = components["schemas"]["BookingCorrection"];
export type MovePreview = components["schemas"]["MovePreview"];
export type MoveExecuted = components["schemas"]["MoveExecuted"];
export type JoinWaitlistRequest = components["schemas"]["JoinWaitlistRequest"];
export type WaitlistJoined = components["schemas"]["WaitlistJoined"];
export type WaitlistEntry = components["schemas"]["WaitlistEntry"];
export type OpenPlace = components["schemas"]["OpenPlace"];
export type ReservedSlot = components["schemas"]["ReservedSlot"];

export interface BookingExportParameters extends Record<string, string> {
  from: string;
  to: string;
  separator: string;
  encoding: string;
}

export interface CreditPageOptions {
  cursor?: string;
  limit?: number;
}

function creditPageQuery(options: CreditPageOptions): string {
  return new URLSearchParams({ limit: String(options.limit ?? 50), ...(options.cursor ? { cursor: options.cursor } : {}) }).toString();
}

export interface GuestFeePeriod extends Record<string, string> {
  from: string;
  to: string;
}

export type ExportedLog = "audit" | "messages";

function logExportQuery(parameters: LogExportParameters): string {
  return new URLSearchParams(Object.entries(parameters)
    .filter((entry): entry is [string, string] => Boolean(entry[1]))).toString();
}

export interface LogExportParameters {
  from?: string;
  to?: string;
  separator: string;
  encoding: string;
}

export interface RosterExportParameters extends Record<string, string> {
  query: string;
  membershipTypeId: string;
  sourceId: string;
  separator: string;
  encoding: string;
}

export interface RosterCriteria {
  query?: string;
  cursor?: string;
  limit?: number;
  membershipTypeId?: string;
  currentMembers?: boolean;
  role?: Role;
  credentialStates?: CredentialState[];
  sortBy?: RosterSortField;
  sortDirection?: RosterSortDirection;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly problem?: Problem,
    readonly retryAfterSeconds?: number,
    readonly requestAttempts = 1
  ) {
    super(problem?.type ?? `HTTP ${status}`);
  }
}

const ACCESS_DENIED = "urn:courtside:error:access-denied";
const ADMISSION_REFUSALS = new Set([
  "urn:courtside:error:request-rate-limited",
  "urn:courtside:error:operation-capacity-exhausted"
]);
const LONGEST_ADMISSION_WAIT_SECONDS = 5;

async function send(path: string, init: RequestInit, notifyUnauthorized: boolean,
                    announceSessionChange: boolean, maximumRequests = 2): Promise<Response> {
  init.signal?.throwIfAborted();
  const write = Boolean(init.method) && init.method !== "GET" && init.method !== "HEAD";
  const sent = write ? await abortable(usableCsrfToken, init.signal ?? undefined) : undefined;
  init.signal?.throwIfAborted();
  let requestAttempts = 1;
  let response = await fetch(path, carrying(init, sent));
  let problem = await problemIn(response);
  init.signal?.throwIfAborted();
  // A request that started alongside this one can mint a token of its own and replace the cookie,
  // and the rotation is what tells that refusal apart from one the account has actually earned.
  if (write && problem?.type === ACCESS_DENIED && csrfToken() !== sent && requestAttempts < maximumRequests) {
    const replacement = await abortable(usableCsrfToken, init.signal ?? undefined);
    init.signal?.throwIfAborted();
    requestAttempts++;
    response = await fetch(path, carrying(init, replacement));
    problem = await problemIn(response);
    init.signal?.throwIfAborted();
  }
  const admissionWait = retryAfterSeconds(response);
  if (!write && response.status === 429 && ADMISSION_REFUSALS.has(problem?.type ?? "")
    && admissionWait !== undefined && admissionWait <= LONGEST_ADMISSION_WAIT_SECONDS) {
    await pause(admissionWait * 1000, init.signal ?? undefined);
    requestAttempts++;
    response = await fetch(path, carrying(init, sent));
    problem = await problemIn(response);
    init.signal?.throwIfAborted();
  }
  if (!response.ok) {
    if (response.status === 401 && notifyUnauthorized) {
      await clearPersonalBookingsOfflineData();
      init.signal?.throwIfAborted();
      notifyOtherClientsOfSessionChange();
      window.dispatchEvent(new Event("courtside:unauthenticated"));
    }
    throw new ApiError(response.status, problem, retryAfterSeconds(response), requestAttempts);
  }
  if (write && announceSessionChange) {
    await clearPersonalBookingsOfflineData();
    init.signal?.throwIfAborted();
    notifyOtherClientsOfSessionChange();
  }
  return response;
}

function retryAfterSeconds(response: Response): number | undefined {
  const advice = response.headers.get("Retry-After");
  const seconds = advice !== null && /^\d+$/.test(advice) ? Number(advice) : undefined;
  return seconds !== undefined && Number.isSafeInteger(seconds) ? seconds : undefined;
}

function pause(milliseconds: number, signal?: AbortSignal): Promise<void> {
  if (!signal) return new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(abortReason(signal));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, milliseconds);
    signal.addEventListener("abort", cancel, { once: true });
  });
}

// The service worker marks a page it answers from its reduced copy.
type KeptPage<T> = T & { kept?: boolean };

function keptCopy(kept = false): RequestInit {
  return kept ? { headers: { "X-Courtside-Kept-Copy": "1" } } : {};
}

async function request<T>(path: string, init: RequestInit = {}, notifyUnauthorized = true,
                          announceSessionChange = false, maximumRequests = 2): Promise<T> {
  const response = await send(path, init, notifyUnauthorized, announceSessionChange, maximumRequests);
  if (response.status === 204 || response.headers.get("Content-Length") === "0") {
    return undefined as T;
  }
  const body = await response.text();
  return body ? JSON.parse(body) as T : undefined as T;
}

export interface OfferedFile {
  fileName: string;
  content: Blob;
}

async function requestFile(path: string, init: RequestInit): Promise<OfferedFile> {
  const response = await send(path, init, true, false);
  return { fileName: fileNameIn(response.headers.get("Content-Disposition")), content: await response.blob() };
}

// The instance names the file and the name is ASCII by construction, so anything else in that
// header is a header this client did not ask for and does not follow.
function fileNameIn(disposition: string | null): string {
  const quoted = /filename="([A-Za-z0-9._-]+)"/.exec(disposition ?? "");
  return quoted ? quoted[1] : "courtside-export.csv";
}

async function problemIn(response: Response): Promise<Problem | undefined> {
  return response.ok || !response.headers.get("content-type")?.includes("application/problem+json")
    ? undefined
    : (await response.json()) as Problem;
}

function carrying(init: RequestInit, token: string | undefined): RequestInit {
  const headers = new Headers(init.headers);
  if (token) {
    headers.set("X-XSRF-TOKEN", token);
  }
  return { ...init, headers, credentials: "same-origin" };
}

async function usableCsrfToken(): Promise<string | undefined> {
  return csrfToken() || await reissuedCsrfToken();
}

// Writes that start together would otherwise each ask for a token and read a different one.
let reissuing: Promise<unknown> | undefined;

// Signing out clears the token, so the write that follows would carry none and come back 403 —
// a refusal the sign-in form can only report as a rejected credential.
async function reissuedCsrfToken(): Promise<string | undefined> {
  const pending = reissuing ??= reissue()
    .catch((failure: unknown) => warnAbout("CSRF token reissue failed", failure))
    .finally(() => { reissuing = undefined; });
  await pending;
  return csrfToken();
}

async function reissue(): Promise<void> {
  const response = await fetch("/api/session", { credentials: "same-origin" });
  const wait = retryAfterSeconds(response);
  if (response.status === 429 && wait !== undefined && wait <= LONGEST_ADMISSION_WAIT_SECONDS) {
    await pause(wait * 1000);
    await fetch("/api/session", { credentials: "same-origin" });
  }
}

function csrfToken(): string | undefined {
  const name = location.protocol === "https:" ? "__Host-XSRF-TOKEN" : "XSRF-TOKEN";
  const cookie = document.cookie.split("; ")
    .find((entry) => entry.startsWith(`${name}=`));
  return cookie ? decodeURIComponent(cookie.substring(name.length + 1)) : undefined;
}

function withPeriod(path: string, period?: StatisticsPeriodQuery): string {
  return period ? `${path}?${new URLSearchParams(period).toString()}` : path;
}

export const api = {
  session: (signal?: AbortSignal) => request<SessionStatus>("/api/session", { signal }),
  config: () => request<ClubConfig>("/api/public/config"),
  changeOwnLocale: (locale: string) => request<void>("/api/account/locale", {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ locale })
  }),
  accountSessions: () => request<AccountSession[]>("/api/account/sessions"),
  endAccountSession: (handle: string, current = false) => request<void>(
    `/api/account/sessions/${encodeURIComponent(handle)}`, { method: "DELETE" }, true, current
  ),
  endOwnSessions: () => request<void>("/api/account/sessions", { method: "DELETE" }, true, true),
  register: (registration: RegistrationRequest) => request<void>("/api/registration", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(registration)
  }),
  verifyRegistration: (code: string) => request<void>("/api/registration/verification", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code })
  }),
  closeOwnAccount: () => request<void>("/api/account", { method: "DELETE" }, true, true),
  requestPasswordReset: (username: string) => request<void>("/api/account-recovery/password", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username })
  }),
  redeemPasswordReset: (code: string, password: string) => request<void>(
    "/api/account-recovery/password/redemption", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, password })
    }),
  requestUsernameReminder: (email: string) => request<void>("/api/account-recovery/usernames", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email })
  }),
  reauthenticate: (password: string, code?: string, credential?: WebAuthnAssertionCredential, signal?: AbortSignal) => request<void>("/api/session/reauthentication", {
    method: "POST", headers: { "Content-Type": "application/json" }, signal, body: JSON.stringify({ password, code, credential })
  }),
  webauthnRegistrationOptions: (signal?: AbortSignal) => request<WebAuthnCreationOptions>("/api/account/mfa/webauthn/registration-options", { method: "POST", signal }),
  registerWebauthn: (label: string, credential: WebAuthnRegistrationCredential, signal?: AbortSignal) => request<MfaRecoveryCodeSet>("/api/account/mfa/webauthn", {
    method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ label, credential })
  }, true, true),
  renameWebauthn: (id: string, label: string, signal?: AbortSignal) => request<void>(`/api/account/mfa/webauthn/credentials/${encodeURIComponent(id)}`, {
    method: "PATCH", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ label })
  }, true, true),
  removeWebauthn: (id: string, signal?: AbortSignal) => request<void>(`/api/account/mfa/webauthn/credentials/${encodeURIComponent(id)}`, { method: "DELETE", signal }, true, true),
  webauthnProofOptions: (signal?: AbortSignal) => request<WebAuthnRequestOptions>("/api/account/mfa/webauthn/authentication-options", { method: "POST", signal }),
  webauthnLoginOptions: (signal?: AbortSignal) => request<WebAuthnRequestOptions>("/api/session/mfa/webauthn/options", { method: "POST", signal }, false),
  completeWebauthnLogin: (credential: WebAuthnAssertionCredential, signal?: AbortSignal) => request<void>("/api/session/mfa/webauthn", {
    method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(credential)
  }, false, true),
  accountMfa: (accountId: string, signal?: AbortSignal) => request<MfaAdministrativeStatus>(`/api/admin/accounts/${encodeURIComponent(accountId)}/mfa`, { signal }),
  recoverAccountMfa: (accountId: string, signal?: AbortSignal) => request<void>(`/api/admin/accounts/${encodeURIComponent(accountId)}/mfa-recovery`, {
    method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identityChecked: true })
  }, true, true),
  redeemMfaRecovery: (username: string, code: string, password: string, signal?: AbortSignal) => request<void>("/api/account-recovery/mfa/redemption", {
    method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, code, password })
  }),
  ownMfa: (signal?: AbortSignal) => request<MfaStatus>("/api/account/mfa", { signal }),
  beginTotpEnrollment: (signal?: AbortSignal) => request<TotpEnrollment>("/api/account/mfa/totp", { method: "POST", signal }),
  confirmTotpEnrollment: (code: string, signal?: AbortSignal) => request<MfaRecoveryCodeSet>("/api/account/mfa/totp/confirmation", {
    method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code })
  }, true, true),
  replaceRecoveryCodes: (signal?: AbortSignal) => request<MfaRecoveryCodeSet>("/api/account/mfa/recovery-codes", { method: "POST", signal }, true, true),
  removeTotp: (signal?: AbortSignal) => request<void>("/api/account/mfa/totp", { method: "DELETE", signal }, true, true),
  disableMfa: (signal?: AbortSignal) => request<void>("/api/account/mfa", { method: "DELETE", signal }, true, true),
  completeMfaLogin: (code: string, signal?: AbortSignal) => request<void>("/api/session/mfa", {
    method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code })
  }, false, true),
  changeOwnPassword: (currentPassword: string, newPassword: string) => request<void>(
    "/api/account/password", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword, newPassword })
    }, true, true
  ),
  ownMessageChoices: () => request<MessageChoice[]>("/api/account/messages"),
  chooseOwnMessages: (declined: MessageKind[]) => request<void>("/api/account/messages", {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ declined })
  }),
  ownMessageChannels: () => request<MessageChannelChoice[]>("/api/account/messages/channels"),
  chooseOwnMessageChannels: (declined: MessageChannel[]) => request<void>("/api/account/messages/channels", {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ declined })
  }),
  ownNotifications: (cursor?: string, limit = 50, read?: boolean) => request<NotificationPage>(
    `/api/account/notifications?${new URLSearchParams({ limit: String(limit), ...(cursor ? { cursor } : {}), ...(read === undefined ? {} : { read: String(read) }) })}`
  ),
  markNotificationRead: (notificationId: string) => request<void>(
    `/api/account/notifications/${notificationId}/read`, { method: "POST" }
  ),
  markAllNotificationsRead: () => request<void>("/api/account/notifications/read", { method: "POST" }),
  adminConfig: () => request<AdminClubConfig>("/api/admin/config"),
  changeAdminConfig: (config: ClubConfigRequest) => request<AdminClubConfig>("/api/admin/config", {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(config)
  }),
  uploadClubLogo: (file: File) => {
    const body = new FormData();
    body.set("file", file);
    return request<AdminClubConfig>("/api/admin/config/logo", { method: "PUT", body });
  },
  deleteClubLogo: () => request<AdminClubConfig>("/api/admin/config/logo", { method: "DELETE" }),
  ruleSets: () => request<RuleSet[]>("/api/admin/rule-sets"),
  createRuleSet: (ruleSet: RuleSetRequest) => request<RuleSet>("/api/admin/rule-sets", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ruleSet)
  }),
  changeRuleSet: (ruleSetId: string, ruleSet: RuleSetRequest) => request<RuleSet>(
    `/api/admin/rule-sets/${ruleSetId}`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ruleSet)
    }
  ),
  setRuleSetActive: (ruleSetId: string, active: boolean) => request<RuleSet>(
    `/api/admin/rule-sets/${ruleSetId}/active`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active })
    }
  ),
  removeRule: (ruleSetId: string, ruleType: RuleType) => request<void>(
    `/api/admin/rule-sets/${ruleSetId}/rules/${ruleType}`, { method: "DELETE" }
  ),
  ruleTypes: () => request<RuleTypeConfiguration[]>("/api/admin/rule-types"),
  rules: (ruleSetId: string) => request<RuleDefinition[]>(`/api/admin/rule-sets/${ruleSetId}/rules`),
  setRule: (ruleSetId: string, ruleType: RuleType, params: Record<string, number>) => request<RuleDefinition>(
    `/api/admin/rule-sets/${ruleSetId}/rules/${ruleType}`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ params })
    }
  ),
  courtImpact: (courtId: string) => request<Impact>(`/api/admin/impact/courts/${courtId}`),
  bookingCardImpact: (cardId: string) => request<Impact>(`/api/admin/impact/booking-cards/${cardId}`),
  openingHoursImpact: (day: DayOfWeek, effectiveFrom: string, opensAt?: string, closesAt?: string) => request<Impact>(
    `/api/admin/impact/opening-hours/${day}?${new URLSearchParams({
      effectiveFrom,
      ...(opensAt ? { opensAt } : {}),
      ...(closesAt ? { closesAt } : {})
    }).toString()}`
  ),
  openingPeriodImpact: (period: OpeningPeriodImpactRequest) => request<Impact>("/api/admin/impact/opening-periods?limit=1", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(period)
  }),
  courtClosureImpact: (closure: CourtClosureImpactRequest) => request<Impact>("/api/admin/impact/court-closures?limit=1", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(closure)
  }),
  adminCourts: () => request<AdminCourt[]>("/api/admin/courts"),
  createAdminCourt: (court: CourtRequest) => request<AdminCourt>("/api/admin/courts", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(court)
  }),
  changeAdminCourt: (id: string, court: CourtRequest) => request<AdminCourt>(`/api/admin/courts/${id}`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(court)
  }),
  setAdminCourtActive: (id: string, active: boolean) => request<AdminCourt>(`/api/admin/courts/${id}/active`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active })
  }),
  adminAccessGrants: () => request<AccessGrantOverview>("/api/admin/access-grants"),
  retryAdminAccessGrant: (id: string) => request<AdminAccessGrant>(`/api/admin/access-grants/${id}/retry`, { method: "POST" }),
  checkAccessControl: () => request<void>("/api/admin/access-control/check", { method: "POST" }),
  adminAccessControlCheck: () => request<AccessControlCheck>("/api/admin/access-control/check"),
  adminAccessControlGroups: () => request<AccessControlGroups>("/api/admin/access-control/groups"),
  adminAccessPoints: () => request<AccessPoint[]>("/api/admin/access-points"),
  occupancyKeyStatus: () => request<OccupancyKeyStatus>("/api/admin/occupancy-key"),
  createOccupancyKey: () => request<IssuedOccupancyKey>("/api/admin/occupancy-key", { method: "POST" }),
  revokeOccupancyKey: () => request<void>("/api/admin/occupancy-key", { method: "DELETE" }),
  createAdminAccessPoint: (accessPoint: AccessPointRequest) => request<AccessPoint>("/api/admin/access-points", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(accessPoint)
  }),
  changeAdminAccessPoint: (id: string, accessPoint: AccessPointRequest) => request<AccessPoint>(`/api/admin/access-points/${id}`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(accessPoint)
  }),
  setAdminAccessPointActive: (id: string, active: boolean) => request<AccessPoint>(`/api/admin/access-points/${id}/active`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active })
  }),
  adminOpeningHours: () => request<OpeningHours[]>("/api/admin/opening-hours"),
  setAdminWeeklyOpeningHours: (effectiveFrom: string | undefined, days: OpeningHours[]) => request<OpeningHours[]>(
    "/api/admin/opening-hours", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ effectiveFrom, days })
    }
  ),
  adminOpeningSchedule: () => request<OpeningWeek[]>("/api/admin/opening-hours/schedule"),
  removeScheduledOpeningHours: (effectiveFrom: string) => request<void>(
    `/api/admin/opening-hours/schedule/${effectiveFrom}`, { method: "DELETE" }
  ),
  adminOpeningPeriods: () => request<OpeningPeriod[]>("/api/admin/opening-periods"),
  createAdminOpeningPeriod: (period: CreateOpeningPeriodRequest) => request<OpeningPeriod>("/api/admin/opening-periods", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(period)
  }),
  changeAdminOpeningPeriod: (id: string, period: CreateOpeningPeriodRequest) => request<OpeningPeriod>(`/api/admin/opening-periods/${id}`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(period)
  }),
  removeAdminOpeningPeriod: (id: string) => request<void>(`/api/admin/opening-periods/${id}`, { method: "DELETE" }),
  adminCourtClosures: () => request<CourtClosure[]>("/api/admin/court-closures"),
  createAdminCourtClosure: (closure: CreateCourtClosureRequest) => request<CourtClosure>("/api/admin/court-closures", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(closure)
  }),
  changeAdminCourtClosure: (id: string, closure: CreateCourtClosureRequest) => request<CourtClosure>(`/api/admin/court-closures/${id}`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(closure)
  }),
  removeAdminCourtClosure: (id: string) => request<void>(`/api/admin/court-closures/${id}`, { method: "DELETE" }),
  adminBookingCards: () => request<BookingCard[]>("/api/admin/booking-cards"),
  createAdminBookingCard: (card: BookingCardRequest) => request<BookingCard>("/api/admin/booking-cards", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(card)
  }),
  changeAdminBookingCard: (id: string, card: BookingCardRequest) => request<BookingCard>(`/api/admin/booking-cards/${id}`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(card)
  }),
  setAdminBookingCardActive: (id: string, active: boolean) => request<BookingCard>(`/api/admin/booking-cards/${id}/active`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active })
  }),
  adminParticipantCards: () => request<ParticipantCard[]>("/api/admin/participant-cards"),
  createParticipantCard: (card: ParticipantCardRequest) => request<ParticipantCard>("/api/admin/participant-cards", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(card)
  }),
  changeParticipantCard: (id: string, card: ParticipantCardRequest) => request<ParticipantCard>(`/api/admin/participant-cards/${id}`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(card)
  }),
  setParticipantCardActive: (id: string, active: boolean) => request<ParticipantCard>(`/api/admin/participant-cards/${id}/active`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active })
  }),
  roster: ({ query, cursor, limit = 50, membershipTypeId, currentMembers, role, credentialStates,
    sortBy = "NAME", sortDirection = "ASC" }: RosterCriteria = {}) => request<RosterPage>(
    "/api/admin/roster-search", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ limit, ...(query ? { query } : {}), ...(cursor ? { cursor } : {}),
        ...(membershipTypeId ? { membershipTypeId } : {}), ...(currentMembers ? { currentMembers } : {}),
        ...(role ? { role } : {}),
        ...(credentialStates?.length ? { credentialStates } : {}), sortBy, sortDirection })
    }
  ),
  person: (personId: string) => request<RosterEntry>(`/api/admin/roster/${personId}`),
  createPerson: (person: PersonRequest) => request<RosterEntry>("/api/admin/roster", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(person)
  }),
  changePerson: (personId: string, person: PersonRequest) => request<RosterEntry>(`/api/admin/roster/${personId}`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(person)
  }),
  createAccount: (personId: string, account: AccountRequest) => request<RosterEntry>(
    `/api/admin/roster/${personId}/account`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(account)
    }
  ),
  changeAccountRoles: (personId: string, roles: Role[]) => request<RosterEntry>(
    `/api/admin/roster/${personId}/account/roles`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ roles })
    }
  ),
  changeAccountLocale: (personId: string, locale: string) => request<RosterEntry>(
    `/api/admin/roster/${personId}/account/locale`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ locale })
    }
  ),
  changeAccountUsername: (personId: string, username: string) => request<RosterEntry>(
    `/api/admin/roster/${personId}/account/username`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username })
    }
  ),
  requestAccountCredentials: (personId: string) => request<RosterEntry>(
    `/api/admin/roster/${personId}/account/credentials`, { method: "POST" }
  ),
  exportPersonData: (personId: string) => request<SubjectAccessExport>(
    `/api/admin/export/person/${personId}`, { method: "POST" }
  ),
  setAccountActive: (personId: string, active: boolean) => request<RosterEntry>(
    `/api/admin/roster/${personId}/account/active`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active })
    }
  ),
  endAccountSessions: (personId: string) => request<void>(
    `/api/admin/roster/${personId}/account/sessions`, { method: "DELETE" }
  ),
  endAllSessions: () => request<void>("/api/admin/sessions", { method: "DELETE" }),
  assignMembership: (personId: string, membership: MembershipRequest) => request<RosterEntry>(
    `/api/admin/roster/${personId}/membership`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(membership)
    }
  ),
  endMembership: (personId: string) => request<void>(
    `/api/admin/roster/${personId}/membership`, { method: "DELETE" }
  ),
  membershipPeriods: (personId: string) => request<MembershipPeriod[]>(
    `/api/admin/roster/${personId}/membership-periods`
  ),
  addMembershipPeriod: (personId: string, period: MembershipPeriodRequest) => request<MembershipPeriod>(
    `/api/admin/roster/${personId}/membership-periods`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(period)
    }
  ),
  correctMembershipPeriod: (personId: string, periodId: string, period: MembershipPeriodRequest) => request<MembershipPeriod>(
    `/api/admin/roster/${personId}/membership-periods/${periodId}`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(period)
    }
  ),
  removeMembershipPeriod: (personId: string, periodId: string) => request<void>(
    `/api/admin/roster/${personId}/membership-periods/${periodId}`, { method: "DELETE" }
  ),
  guardianRelationships: (personId: string) => request<GuardianRelationship[]>(
    `/api/admin/roster/${personId}/guardianships`
  ),
  createGuardianRelationship: (personId: string, relationship: GuardianRelationshipRequest) => request<GuardianRelationship>(
    `/api/admin/roster/${personId}/guardianships`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(relationship)
    }
  ),
  changeGuardianRelationship: (personId: string, relationshipId: string, change: GuardianRelationshipChange) => request<GuardianRelationship>(
    `/api/admin/roster/${personId}/guardianships/${relationshipId}`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change)
    }
  ),
  removeGuardianRelationship: (personId: string, relationshipId: string) => request<void>(
    `/api/admin/roster/${personId}/guardianships/${relationshipId}`, { method: "DELETE" }
  ),
  endGuardianRelationship: (personId: string, relationshipId: string) => request<GuardianRelationship>(
    `/api/admin/roster/${personId}/guardianships/${relationshipId}/end`, { method: "POST" }
  ),
  membershipTypes: () => request<MembershipType[]>("/api/admin/membership-types"),
  membershipType: (id: string) => request<MembershipType>(`/api/admin/membership-types/${id}`),
  createMembershipType: (type: MembershipTypeRequest) => request<MembershipType>("/api/admin/membership-types", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(type)
  }),
  changeMembershipType: (id: string, type: MembershipTypeRequest) => request<MembershipType>(
    `/api/admin/membership-types/${id}`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(type)
    }
  ),
  setMembershipTypeActive: (id: string, active: boolean) => request<MembershipType>(
    `/api/admin/membership-types/${id}/active`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active })
    }
  ),
  importSources: () => request<ImportSource[]>("/api/admin/import/sources"),
  importSource: (sourceId: string) => request<ImportSource>(`/api/admin/import/sources/${sourceId}`),
  createImportSource: (source: ImportSourceRequest) => request<ImportSource>("/api/admin/import/sources", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(source)
  }),
  changeImportSource: (sourceId: string, source: ImportSourceRequest) => request<ImportSource>(
    `/api/admin/import/sources/${sourceId}`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(source)
    }
  ),
  deleteImportSource: (sourceId: string) => request<void>(
    `/api/admin/import/sources/${sourceId}`, { method: "DELETE" }
  ),
  externalReferences: (sourceId: string, cursor?: string, limit = 50) => request<ExternalReferencePage>(
    `/api/admin/import/sources/${sourceId}/references?${new URLSearchParams({
      limit: String(limit), ...(cursor ? { cursor } : {})
    })}`
  ),
  linkExternalReference: (sourceId: string, reference: ExternalReferenceRequest) => request<ExternalReference>(
    `/api/admin/import/sources/${sourceId}/references`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(reference)
    }
  ),
  unlinkExternalReference: (sourceId: string, referenceId: string) => request<void>(
    `/api/admin/import/sources/${sourceId}/references/${referenceId}`,
    { method: "DELETE" }
  ),
  // No Content-Type: only the browser knows the boundary it is about to write.
  supportedEncodings: () => request<string[]>("/api/admin/import/encodings"),
  facilityUtilisation: (period?: { from: string; to: string }) => request<FacilityUtilisation>(
    period
      ? `/api/admin/reports/facility-utilisation?${new URLSearchParams(period).toString()}`
      : "/api/admin/reports/facility-utilisation"),
  usageReport: (period?: StatisticsPeriodQuery) =>
    request<UsageReport>(withPeriod("/api/admin/reports/usage", period)),
  statisticsRange: () => request<StatisticsRange>("/api/admin/statistics/range"),
  utilisationStatistics: (period?: StatisticsPeriodQuery) =>
    request<UtilisationStatistics>(withPeriod("/api/admin/statistics/utilisation", period)),
  bookingStatistics: (period?: StatisticsPeriodQuery) =>
    request<BookingStatistics>(withPeriod("/api/admin/statistics/bookings", period)),
  memberStatistics: (period?: StatisticsPeriodQuery) =>
    request<MemberStatistics>(withPeriod("/api/admin/statistics/members", period)),
  messageStatistics: (period?: StatisticsPeriodQuery) =>
    request<MessageStatistics>(withPeriod("/api/admin/statistics/messages", period)),
  guestFees: (period?: GuestFeePeriod) => request<GuestFeeReport>(
    period ? `/api/treasury/guest-fees?${new URLSearchParams(period).toString()}` : "/api/treasury/guest-fees",
    { method: "POST" }),
  creditHolders: (query?: string) => query ? api.searchCreditAccounts(query) : api.listCreditHolders(),
  listCreditHolders: () => request<CreditHolder[]>("/api/treasury/credit/accounts"),
  searchCreditAccounts: (query: string) => request<CreditHolder[]>("/api/treasury/credit/account-search", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query })
  }),
  creditEntries: (accountId: string, options: CreditPageOptions = {}) => request<CreditLedgerPage>(
    `/api/treasury/credit/accounts/${encodeURIComponent(accountId)}/entries?${creditPageQuery(options)}`),
  recordCreditEntry: (accountId: string, entry: CreditEntryRequest, idempotencyKey: string) => request<CreditEntry>(
    `/api/treasury/credit/accounts/${encodeURIComponent(accountId)}/entries`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(entry)
    }),
  payPalRefundOptions: (accountId: string) => request<PayPalRefundOptions>(
    `/api/treasury/paypal/refunds?${new URLSearchParams({ accountId }).toString()}`),
  refundPayPalPayment: (orderId: string) => request<PayPalRefund>("/api/treasury/paypal/refunds", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId })
  }),
  payPalSettings: () => request<PayPalSettings>("/api/treasury/paypal"),
  savePayPalSettings: (settings: PayPalSettingsRequest) => request<PayPalSettings>("/api/treasury/paypal", {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings)
  }),
  removePayPalCredentials: () => request<void>("/api/treasury/paypal", { method: "DELETE" }),
  checkPayPalConnection: () => request<PayPalConnectionCheckResult>("/api/treasury/paypal/check", { method: "POST" }),
  payPalAvailability: () => request<PayPalAvailability>("/api/payments/paypal/availability"),
  createPayPalOrder: (bookingId: string) => request<PayPalOrder>("/api/payments/paypal/orders", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bookingId })
  }),
  capturePayPalOrder: (orderId: string) => request<PayPalCapture>(
    `/api/payments/paypal/orders/${encodeURIComponent(orderId)}/capture`, { method: "POST" }),
  cancelPayPalOrder: (orderId: string) => request<PayPalCapture>(
    `/api/payments/paypal/orders/${encodeURIComponent(orderId)}/cancel`, { method: "POST" }),
  exportGuestFees: (period: GuestFeePeriod & { separator: string }) => requestFile(
    `/api/treasury/guest-fees/export?${new URLSearchParams(period).toString()}`, { method: "POST" }),
  exportBookings: (parameters: BookingExportParameters) => requestFile(
    `/api/admin/export/bookings?${new URLSearchParams(parameters).toString()}`, { method: "POST" }),
  exportAuditLog: (parameters: LogExportParameters) => requestFile(
    `/api/admin/export/audit?${logExportQuery(parameters)}`, { method: "POST" }),
  exportMessageLog: (parameters: LogExportParameters) => requestFile(
    `/api/admin/export/messages?${logExportQuery(parameters)}`, { method: "POST" }),
  exportRoster: (parameters: RosterExportParameters) => requestFile(
    "/api/admin/export/roster", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(
        Object.entries(parameters).filter(([, value]) => value)))
    }),
  createImportPreview: (sourceId: string, file: File, mode: SnapshotMode, encoding: string) => {
    const form = new FormData();
    form.append("file", file);
    form.append("mode", mode);
    form.append("encoding", encoding);
    return request<ImportPreview>(
      `/api/admin/import/sources/${sourceId}/previews`, { method: "POST", body: form }
    );
  },
  importPreview: (previewId: string) => request<ImportPreview>(`/api/admin/import/previews/${previewId}`),
  executeImportPreview: (previewId: string, confirmRemovals: boolean) => request<ImportRun>(
    `/api/admin/import/previews/${previewId}/execution`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirmRemovals })
    }
  ),
  importRuns: (sourceId: string) => request<ImportRun[]>(`/api/admin/import/sources/${sourceId}/runs`),
  retentionPolicies: () => request<RetentionPolicy[]>("/api/admin/retention/policies"),
  setRetentionPolicy: (category: RetentionCategory, retainMonths: number) => request<RetentionPolicy>(
    `/api/admin/retention/policies/${category}`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ retainMonths })
    }),
  removeRetentionPolicy: (category: RetentionCategory) => request<void>(
    `/api/admin/retention/policies/${category}`, { method: "DELETE" }),
  previewRetention: () => request<RetentionPreview>("/api/admin/retention/previews", { method: "POST" }),
  runRetention: (previewId: string) => request<RetentionRun>(
    `/api/admin/retention/previews/${encodeURIComponent(previewId)}/run`, { method: "POST" }),
  audit: (cursor?: string, limit = 50, subjectId?: string) => request<AuditPage>(
    `/api/admin/audit?${new URLSearchParams({
      limit: String(limit),
      ...(cursor ? { cursor } : {}),
      ...(subjectId ? { subjectId } : {})
    })}`
  ),
  searchAudit: (criteria: AuditSearch) => request<AuditPage>("/api/admin/audit/search", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(criteria)
  }),
  operationalLogs: (criteria: OperationalLogSearchRequest) => request<OperationalLogPage>(
    "/api/admin/operational-logs/search", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(criteria)
    }
  ),
  operatorHealth: () => request<OperatorHealth>("/api/admin/operator-health"),
  messages: (cursor?: string, limit = 50, options: { unsettled?: boolean; personId?: string } = {}) =>
    request<MessagePage>(
      `/api/admin/messages?${new URLSearchParams({
        limit: String(limit),
        ...(cursor ? { cursor } : {}),
        ...(options.unsettled ? { unsettled: "true" } : {}),
        ...(options.personId ? { personId: options.personId } : {})
      })}`
    ),
  messageTemplates: () => request<MessageTemplate[]>("/api/admin/message-templates"),
  changeMessageTemplate: (kind: MessageKind, language: MessageTemplateLanguage, text: MessageTemplateText) =>
    request<void>(`/api/admin/message-templates/${kind}/${language}`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(text)
    }),
  resetMessageTemplate: (kind: MessageKind, language: MessageTemplateLanguage) =>
    request<void>(`/api/admin/message-templates/${kind}/${language}`, { method: "DELETE" }),
  previewMessageTemplate: (kind: MessageKind, language: MessageTemplateLanguage, text: MessageTemplateText) =>
    request<MessageTemplateText>(`/api/admin/message-templates/${kind}/${language}/preview`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(text)
    }),
  source: () => request<SourceOffer>("/api/source"),
  courts: () => request<PublicCourt[]>("/api/public/courts"),
  bookingGrid: (range?: { from: string; to: string }) => request<BookingGrid>(
    `/api/public/booking-grid?${new URLSearchParams(range ?? {}).toString()}`),
  allocations: (date: string) => request<Allocation[]>(
    `/api/bookings?${new URLSearchParams({ date })}`
  ),
  allocationsBetween: (from: string, to: string) => request<Allocation[]>(
    `/api/bookings?${new URLSearchParams({ from, to })}`
  ),
  bookingCards: () => request<PublicBookingCard[]>("/api/public/booking-cards"),
  bookingCardLegend: () => request<BookingCardLegendEntry[]>("/api/public/booking-card-legend"),
  participantCards: () => request<PublicParticipantCard[]>("/api/public/participant-cards"),
  participantMembers: (query: string) => request<PublicParticipantMember[]>(
    "/api/public/participant-members", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query })
    }
  ),
  createBooking: (booking: CreateBookingRequest, idempotencyKey: string) => request<BookingCreated>("/api/bookings", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(booking)
  }),
  bookingEligibility: () => request<BookingEligibility>("/api/booking-eligibility"),
  correctableBooking: (bookingId: string) => request<CorrectableBooking>(`/api/bookings/${bookingId}`),
  correctBooking: (bookingId: string, correction: BookingCorrection) => request<void>(`/api/bookings/${bookingId}`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(correction)
  }),
  cancelBooking: (bookingId: string, reason?: CancellationReason) => request<void>(
    `/api/bookings/${bookingId}?${new URLSearchParams(reason ? { reason } : {})}`, { method: "DELETE" }
  ),
  personalBookings: (options: { view?: PersonalBookingView; cursor?: string; limit?: number; kept?: boolean } = {}) => request<KeptPage<PersonalBookingPage>>(
    `/api/my/bookings?${new URLSearchParams({
      limit: String(options.limit ?? 50),
      ...(options.view ? { view: options.view } : {}),
      ...(options.cursor ? { cursor: options.cursor } : {})
    })}`, keptCopy(options.kept)
  ).then((page) => ({ ...page, items: withoutEndedAccess(page.items) })),
  participations: (cursor?: string, limit = 50, kept = false) => request<ParticipationPage>(
    `/api/my/participations?${new URLSearchParams({ limit: String(limit), ...(cursor ? { cursor } : {}) })}`, keptCopy(kept)
  ).then((page) => ({ ...page, items: withoutEndedAccess(page.items) })),
  ownCredit: (options: CreditPageOptions = {}) => request<CreditLedgerPage>(`/api/my/credit?${creditPageQuery(options)}`),
  doorCodes: (kept = false) => request<AccessCode[]>("/api/my/door-codes", keptCopy(kept)),
  groundsDoorCodes: () => request<DoorCode[]>("/api/grounds/door-codes", { method: "POST" }),
  withdrawParticipation: (bookingId: string) => request<void>(
    `/api/my/participations/${bookingId}`, { method: "DELETE" }
  ),
  dependants: () => request<Dependant[]>("/api/my/dependants"),
  dependantBookingCards: (personId: string) =>
    request<PublicBookingCard[]>(`/api/my/dependants/${personId}/booking-cards`),
  dependantBookings: (personId: string, options: { view?: PersonalBookingView; cursor?: string; limit?: number } = {}) =>
    request<PersonalBookingPage>(`/api/my/dependants/${personId}/bookings?${new URLSearchParams({
      limit: String(options.limit ?? 50),
      ...(options.view ? { view: options.view } : {}),
      ...(options.cursor ? { cursor: options.cursor } : {})
    })}`).then((page) => ({ ...page, items: withoutEndedAccess(page.items) })),
  createDependantBooking: (personId: string, booking: CreateBookingRequest, idempotencyKey: string) => request<BookingCreated>(
    `/api/my/dependants/${personId}/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(booking)
    }
  ),
  correctableDependantBooking: (personId: string, bookingId: string) => request<CorrectableBooking>(
    `/api/my/dependants/${personId}/bookings/${bookingId}`
  ),
  correctDependantBooking: (personId: string, bookingId: string, correction: BookingCorrection) => request<void>(
    `/api/my/dependants/${personId}/bookings/${bookingId}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(correction)
    }
  ),
  cancelDependantBooking: (personId: string, bookingId: string) => request<void>(
    `/api/my/dependants/${personId}/bookings/${bookingId}`, { method: "DELETE" }
  ),
  dependantNotifications: (personId: string, cursor?: string, limit = 50, read?: boolean) => request<NotificationPage>(
    `/api/my/dependants/${personId}/notifications?${new URLSearchParams({ limit: String(limit), ...(cursor ? { cursor } : {}), ...(read === undefined ? {} : { read: String(read) }) })}`
  ),
  requestDependantCredentials: (personId: string) => request<void>(
    `/api/my/dependants/${personId}/credentials`, { method: "POST" }
  ),
  reservedSlots: (date: string) => request<ReservedSlot[]>(
    `/api/reserved-slots?${new URLSearchParams({ date })}`
  ),
  reservedSlotsBetween: (from: string, to: string) => request<ReservedSlot[]>(
    `/api/reserved-slots?${new URLSearchParams({ from, to })}`
  ),
  openPlaces: () => request<OpenPlace[]>("/api/partner-invitations"),
  acceptOpenPlace: (invitationId: string) => request<void>(
    `/api/partner-invitations/${invitationId}/acceptance`, { method: "POST" }
  ),
  publishOpenPlace: (bookingId: string) => request<void>(
    `/api/my/bookings/${bookingId}/partner-invitation`, { method: "PUT" }
  ),
  withdrawOpenPlace: (bookingId: string) => request<void>(
    `/api/my/bookings/${bookingId}/partner-invitation`, { method: "DELETE" }
  ),
  waitlistEntries: () => request<WaitlistEntry[]>("/api/my/waitlist"),
  joinWaitlist: (entry: JoinWaitlistRequest) => request<WaitlistJoined>("/api/my/waitlist", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(entry)
  }),
  leaveWaitlist: (entryId: string) => request<void>(`/api/my/waitlist/${entryId}`, { method: "DELETE" }),
  acceptWaitlistOffer: (entryId: string) => request<BookingCreated>(
    `/api/my/waitlist/${entryId}/acceptance`, { method: "POST" }
  ),
  managedAppointments: (options: {
    view?: ManagedAppointmentView; courtId?: string; cardId?: string; cursor?: string; limit?: number;
  } = {}) => request<ManagedAppointmentPage>(
    `/api/managed/bookings?${new URLSearchParams({
      view: options.view ?? "UPCOMING",
      limit: String(options.limit ?? 20),
      ...(options.courtId ? { courtId: options.courtId } : {}),
      ...(options.cardId ? { cardId: options.cardId } : {}),
      ...(options.cursor ? { cursor: options.cursor } : {})
    })}`
  ),
  managedAppointment: (bookingId: string) => request<ManagedAppointmentDetail>(
    `/api/managed/bookings/${bookingId}`
  ),
  checkIn: (bookingId: string) => request<void>(`/api/my/bookings/${bookingId}/check-in`, { method: "POST" }),
  holdDoorsOpen: (bookingId: string) => request<DoorHold>(`/api/my/bookings/${bookingId}/door-hold`, { method: "POST" }),
  endDoorHold: (bookingId: string) => request<void>(`/api/my/bookings/${bookingId}/door-hold`, { method: "DELETE" }),
  extendHeldBooking: (bookingId: string, endsAt: string) => request<DoorHold>(`/api/my/bookings/${bookingId}/door-hold/extension`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endsAt })
  }),
  emergencyCode: (bookingId: string) => request<EmergencyAccess>(`/api/my/bookings/${bookingId}/emergency-code`, { method: "POST" }),
  participationEmergencyCode: (bookingId: string) => request<EmergencyAccess>(`/api/my/participations/${bookingId}/emergency-code`, { method: "POST" }),
  attendancePolicy: () => request<AttendancePolicy>("/api/admin/attendance-policy"),
  changeAttendancePolicy: (policy: AttendancePolicy) => request<AttendancePolicy>("/api/admin/attendance-policy", {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(policy)
  }),
  recordAttendance: (bookingId: string, outcome: AttendanceOutcome) => request<void>(
    `/api/admin/bookings/${bookingId}/attendance`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ outcome })
    }
  ),
  clearAttendance: (bookingId: string) => request<void>(
    `/api/admin/bookings/${bookingId}/attendance`, { method: "DELETE" }
  ),
  noShows: (personId: string) => request<NoShow[]>(`/api/admin/roster/${personId}/no-shows`),
  liftNoShows: (personId: string) => request<NoShowsLifted>(
    `/api/admin/roster/${personId}/no-shows/lift`, { method: "POST" }
  ),
  previewSeries: (rule: SeriesRuleRequest) => request<SeriesPreview>("/api/booking-series-preview", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(rule)
  }),
  createSeries: (series: CreateSeriesRequest) => request<SeriesCreated>("/api/booking-series", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(series)
  }),
  cancelSeries: (seriesId: string, fromBookingId: string, scope: CancelScope, reason?: CancellationReason) => request<void>(
    `/api/booking-series/${seriesId}?${new URLSearchParams({ fromBookingId, scope, ...(reason ? { reason } : {}) })}`,
    { method: "DELETE" }
  ),
  previewSeriesMove: (seriesId: string, move: MoveRequest) => request<MovePreview>(
    `/api/booking-series/${seriesId}/move/preview`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(move)
    }
  ),
  moveSeries: (seriesId: string, move: MoveRequest) => request<MoveExecuted>(
    `/api/booking-series/${seriesId}/move`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(move)
    }
  ),
  login: async (username: string, password: string, signal?: AbortSignal, maximumRequests = 2) => {
    const response = await send("/api/session", {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ username, password })
    }, false, true, maximumRequests);
    return response.status === 202 ? "mfa-required" as const : undefined;
  },
  changeInitialPassword: (password: string) => request<void>("/api/account/initial-password", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password })
  }, true, true),
  logout: (signal?: AbortSignal) => request<void>("/api/session/logout", { method: "POST", signal }, false, true)
};

import { BaseEntity, LogError, RunView, UserInfo } from "@memberjunction/core";
import { EscapeSQLString } from "@memberjunction/global";
import {
    NotificationEngine,
    NotificationResult,
    SendNotificationParams,
} from "@memberjunction/notifications";

/** Stable `MJ: Applications` ID for the Sonar Open App (`metadata/applications/.sonar-application.json`). */
export const SONAR_APPLICATION_ID = "4F9477FB-BC8B-4CA9-A4FE-C0FB45496285";

/** Canonical `MJ: User Notification Types` names shipped by Sonar (`metadata/notification-types/`). */
export const SONAR_NOTIFICATION_TYPES = {
    SCORE_BAND_TRANSITION: "Sonar: Score Band Transition",
    RECOMPUTE_RUN_FAILED: "Sonar: Recompute Run Failed",
} as const;

/** Stable primary-key UUIDs matching `metadata/notification-types/.sonar-notification-types.json`. */
export const SONAR_NOTIFICATION_TYPE_IDS = {
    SCORE_BAND_TRANSITION: "84A43D4A-9239-47D6-BB19-2E2A12C1A8EB",
    RECOMPUTE_RUN_FAILED: "D61FDFC9-C4D1-44E2-B6CC-EBE296EEDC84",
} as const;

const USER_NOTIFICATIONS_ENTITY = "MJ: User Notifications";
const APPLICATION_ROLES_ENTITY = "MJ: Application Roles";
const USER_ROLES_ENTITY = "MJ: User Roles";
const SCORE_MODELS_ENTITY = "MJ_BizApps_Sonar: Score Models";
const SCORE_BAND_TRANSITIONS_ENTITY = "MJ_BizApps_Sonar: Score Band Transitions";
const AI_AGENT_RUNS_ENTITY = "MJ: AI Agent Runs";
const ACTIONS_ENTITY = "MJ: Actions";

/** Unified Inbox priority levels (Edge 10). */
export type NotificationPriority = "Low" | "Normal" | "High";

/**
 * Edge-10-compatible notification parameters extending `@memberjunction/notifications`'s
 * `SendNotificationParams`. Compiles cleanly against `6.3.0-edge.4`..`edge.8` while forwarding
 * Edge 10 Unified Inbox metadata (`priority`, `needsAction`, `resourceEntityName`,
 * `sourceApplicationId`, `allowFallbackEmail`) natively at runtime.
 */
export interface UnifiedNotificationParams extends SendNotificationParams {
    priority?: NotificationPriority;
    needsAction?: boolean;
    resourceEntityName?: string;
    sourceApplicationId?: string;
    allowFallbackEmail?: boolean;
}

/** Minimal band metadata needed to classify a score band cleanly without I/O. */
export interface BandClassificationInput {
    id?: string | null;
    label?: string | null;
    severity?: number | null;
    isTerminal?: boolean | null;
}

/** Pure notification & auto-completion decision for a single score band transition. */
export interface BandTransitionDecision {
    /** Whether a `Sonar: Score Band Transition` notification should be dispatched. */
    shouldNotify: boolean;
    /** Runtime priority (`High` for risk bands, `Normal` for non-risk alertable transitions). */
    priority: NotificationPriority;
    /** Runtime NeedsAction flag (`true` for risk bands, `false` otherwise). */
    needsAction: boolean;
    /** True when the entity moved into a risk/critical/terminal band. */
    isRiskEntry: boolean;
    /** True when the entity recovered out of a risk band into a healthy band (stamps `ActionCompletedAt`). */
    shouldStampRecoveryCompleted: boolean;
}

/** Input for sending a `Sonar: Score Band Transition` notification (and recovery stamping). */
export interface ScoreBandTransitionNotificationInput {
    modelId: string;
    modelName: string;
    anchorEntityId?: string | null;
    anchorEntityName?: string | null;
    anchorRecordId: string;
    anchorDisplayName?: string | null;
    transitionId?: string | null;
    recomputeRunId?: string | null;
    fromBand: BandClassificationInput | null;
    toBand: BandClassificationInput | null;
    allBands?: readonly BandClassificationInput[];
    direction: "Improving" | "Worsening" | null;
    normalizedScore?: number | null;
    modelOwnerUserId?: string | null;
    accountOwnerUserId?: string | null;
    subscriberUserIds?: readonly string[];
}

/** Summary of band-transition notification + recovery stamping work. */
export interface ScoreBandTransitionNotificationOutcome {
    decision: BandTransitionDecision;
    recipientsNotified: string[];
    notificationsStamped: number;
}

/** Input for sending a `Sonar: Recompute Run Failed` notification on `ScoreRecomputeRun` failure. */
export interface RecomputeRunFailedNotificationInput {
    modelId: string;
    modelName: string;
    recomputeRunId?: string | null;
    errorMessage: string;
    modelOwnerUserId?: string | null;
    triggerType?: string | null;
    additionalRecipientUserIds?: readonly string[];
}

/** Input for sending a `Sonar: Recompute Run Failed` notification on `FactorJob` failure. */
export interface FactorJobFailedNotificationInput {
    jobKind: "Commission" | "Refine" | "Author";
    description?: string | null;
    agentRunId?: string | null;
    targetActionId?: string | null;
    modelId?: string | null;
    modelName?: string | null;
    modelOwnerUserId?: string | null;
    errorMessage: string;
    additionalRecipientUserIds?: readonly string[];
}

/** Summary of a failure notification dispatch. */
export interface RecomputeFailureNotificationOutcome {
    recipientsNotified: string[];
}

/** Parameters for stamping `ActionCompletedAt` on open Unified Inbox notifications. */
export interface StampActionCompletedOptions {
    resourceRecordId: string;
    notificationTypeId?: string;
    userId?: string;
    /** Optional per-row predicate (e.g. scoping recovery to a specific `modelId` in `ResourceConfiguration`). */
    predicate?: (row: BaseEntity) => boolean;
    completedAt?: Date;
}

const LOW_RISK_EXCLUSION_RE = /\b(?:low|no|minimal|non)[\s_-]*risk\b/i;
const RISK_LABEL_RE =
    /\b(?:at[\s_-]*risk|churn[\s_-]*risk|high[\s_-]*risk|risk|critical|danger|severe|lapsed|churned|red)\b/i;
const HEALTHY_LABEL_RE =
    /\b(?:healthy|strong|thriving|excellent|good|optimal|champion|green|engaged|low[\s_-]*risk|no[\s_-]*risk|minimal[\s_-]*risk)\b/i;
const NEUTRAL_OR_WATCH_LABEL_RE = /\b(?:neutral|watch|monitor|moderate|warning|yellow|amber|medium|fair)\b/i;

/**
 * Determine whether a score band represents a Risk / Critical / Terminal state that warrants
 * High-priority + NeedsAction escalation in the Unified Inbox.
 */
export function isRiskBand(
    band: BandClassificationInput | null | undefined,
    allBands?: readonly BandClassificationInput[],
): boolean {
    if (!band) return false;
    const label = (band.label ?? "").trim();
    if (LOW_RISK_EXCLUSION_RE.test(label)) {
        return false;
    }
    if (band.isTerminal === true) {
        return true;
    }
    if (RISK_LABEL_RE.test(label)) {
        return true;
    }
    // Custom-labeled band fallback: highest severity >= 3 in a multi-band set, unless explicitly healthy/neutral.
    if (
        band.severity != null &&
        band.severity >= 3 &&
        !HEALTHY_LABEL_RE.test(label) &&
        !NEUTRAL_OR_WATCH_LABEL_RE.test(label)
    ) {
        if (!allBands || allBands.length === 0) {
            return true;
        }
        const severities = allBands
            .map((b) => b.severity)
            .filter((s): s is number => typeof s === "number");
        if (severities.length > 0 && band.severity === Math.max(...severities)) {
            return true;
        }
    }
    return false;
}

/**
 * Determine whether a score band represents a Healthy recovery state (used to trigger
 * `ActionCompletedAt` auto-completion when an entity recovers out of a risk band).
 */
export function isHealthyBand(
    band: BandClassificationInput | null | undefined,
    allBands?: readonly BandClassificationInput[],
): boolean {
    if (!band) return false;
    if (isRiskBand(band, allBands)) {
        return false;
    }
    const label = (band.label ?? "").trim();
    if (HEALTHY_LABEL_RE.test(label)) {
        return true;
    }
    if (NEUTRAL_OR_WATCH_LABEL_RE.test(label)) {
        return false;
    }
    // Custom-labeled band fallback: best (lowest) severity in a multi-band set with distinct severities.
    if (band.severity != null && allBands && allBands.length >= 2) {
        const severities = allBands
            .map((b) => b.severity)
            .filter((s): s is number => typeof s === "number");
        if (severities.length >= 2) {
            const minSev = Math.min(...severities);
            const maxSev = Math.max(...severities);
            if (minSev < maxSev && band.severity === minSev) {
                return true;
            }
        }
    }
    return false;
}

/**
 * Pure policy classifier for a score band transition:
 * - Moving INTO a risk band -> `priority: 'High'`, `needsAction: true`
 * - Moving OUT OF a risk band INTO a healthy band -> stamps `ActionCompletedAt` on prior open risk
 *   alerts AND sends a `Normal`, `needsAction: false` recovery notice
 * - Other band transitions (e.g. Healthy -> Neutral/Watch, Neutral -> Healthy) -> `priority: 'Normal'`,
 *   `needsAction: false`
 * - Same-band or null target -> no notification
 */
export function classifyBandTransition(
    fromBand: BandClassificationInput | null | undefined,
    toBand: BandClassificationInput | null | undefined,
    allBands?: readonly BandClassificationInput[],
): BandTransitionDecision {
    if (!toBand) {
        return {
            shouldNotify: false,
            priority: "Normal",
            needsAction: false,
            isRiskEntry: false,
            shouldStampRecoveryCompleted: false,
        };
    }
    if (
        fromBand?.id &&
        toBand.id &&
        fromBand.id.trim().toLowerCase() === toBand.id.trim().toLowerCase()
    ) {
        return {
            shouldNotify: false,
            priority: "Normal",
            needsAction: false,
            isRiskEntry: false,
            shouldStampRecoveryCompleted: false,
        };
    }

    const fromRisk = isRiskBand(fromBand, allBands);
    const toRisk = isRiskBand(toBand, allBands);
    const toHealthy = isHealthyBand(toBand, allBands);

    if (toRisk) {
        return {
            shouldNotify: true,
            priority: "High",
            needsAction: true,
            isRiskEntry: true,
            shouldStampRecoveryCompleted: false,
        };
    }

    if (fromRisk && toHealthy) {
        return {
            shouldNotify: true,
            priority: "Normal",
            needsAction: false,
            isRiskEntry: false,
            shouldStampRecoveryCompleted: true,
        };
    }

    return {
        shouldNotify: true,
        priority: "Normal",
        needsAction: false,
        isRiskEntry: false,
        shouldStampRecoveryCompleted: false,
    };
}

/** Deduplicate non-empty user IDs case-insensitively while preserving first-seen casing/order. */
export function deduplicateUserIds(candidates: readonly (string | null | undefined)[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of candidates) {
        const trimmed = raw?.trim();
        if (!trimmed) continue;
        const key = trimmed.toLowerCase();
        if (!seen.has(key)) {
            seen.add(key);
            out.push(trimmed);
        }
    }
    return out;
}

/**
 * Send a notification via `NotificationEngine.Instance.SendNotification` with Edge 10 Unified Inbox
 * metadata. Always routes through `NotificationEngine` (never writes directly to `MJ: User Notifications`)
 * and fails gracefully so notification delivery issues never break domain transactions.
 */
export async function sendUnifiedNotification(
    params: UnifiedNotificationParams,
    contextUser: UserInfo,
): Promise<NotificationResult | null> {
    try {
        await NotificationEngine.Instance.Config(false, contextUser);
        const result = await NotificationEngine.Instance.SendNotification(
            params as SendNotificationParams,
            contextUser,
        );
        if (!result.success) {
            LogError(
                `SonarNotificationService: failed to send '${params.typeNameOrId}' to user ${params.userId}: ${(result.errors ?? []).join("; ") || "unknown error"}`,
            );
        }
        return result;
    } catch (err: unknown) {
        LogError(
            `SonarNotificationService: error sending '${params.typeNameOrId}' to user ${params.userId}: ${err instanceof Error ? err.message : String(err)}`,
        );
        return null;
    }
}

/**
 * Stamp `ActionCompletedAt` on open `MJ: User Notifications` matching `ResourceRecordID`
 * (and optional `NotificationTypeID` / `UserID` / `predicate`).
 *
 * Uses `RunView` with `ResultType: 'entity_object'` and `row.Set('ActionCompletedAt', now)` so it
 * works both before and after Edge 10 entity codegen. Fails gracefully (logs and returns 0) on
 * pre-Edge-10 schemas or transient errors so callers' domain operations are never disrupted.
 */
export async function stampNotificationsActionCompleted(
    options: StampActionCompletedOptions,
    contextUser: UserInfo,
): Promise<number> {
    const recordId = options.resourceRecordId?.trim();
    if (!recordId) return 0;

    try {
        const filters = [
            `ResourceRecordID='${EscapeSQLString(recordId)}'`,
            `ActionCompletedAt IS NULL`,
        ];
        if (options.notificationTypeId) {
            filters.push(`NotificationTypeID='${EscapeSQLString(options.notificationTypeId)}'`);
        }
        if (options.userId) {
            filters.push(`UserID='${EscapeSQLString(options.userId)}'`);
        }

        const res = await new RunView().RunView<BaseEntity>(
            {
                EntityName: USER_NOTIFICATIONS_ENTITY,
                ExtraFilter: filters.join(" AND "),
                ResultType: "entity_object",
            },
            contextUser,
        );

        if (!res.Success) {
            LogError(
                `SonarNotificationService: unable to query open notifications for ResourceRecordID '${recordId}': ${res.ErrorMessage ?? "unknown error"}`,
            );
            return 0;
        }

        const now = options.completedAt ?? new Date();
        let stamped = 0;
        for (const row of res.Results ?? []) {
            if (options.predicate && !options.predicate(row)) {
                continue;
            }
            try {
                row.Set("ActionCompletedAt", now);
                if (await row.Save()) {
                    stamped++;
                } else {
                    LogError(
                        `SonarNotificationService: failed to save ActionCompletedAt on notification ${String(row.Get("ID") ?? "unknown")}: ${row.LatestResult?.CompleteMessage ?? "unknown error"}`,
                    );
                }
            } catch (rowErr: unknown) {
                LogError(
                    `SonarNotificationService: error stamping ActionCompletedAt on notification ${String(row.Get("ID") ?? "unknown")}: ${rowErr instanceof Error ? rowErr.message : String(rowErr)}`,
                );
            }
        }
        return stamped;
    } catch (err: unknown) {
        LogError(
            `SonarNotificationService: error querying open notifications for ResourceRecordID '${recordId}': ${err instanceof Error ? err.message : String(err)}`,
        );
        return 0;
    }
}

/**
 * Resolve Sonar administrator user IDs from `MJ: Application Roles` (`CanAdmin = 1` on the Sonar
 * application) and `MJ: User Roles`, falling back to standard admin role names if no explicit
 * application admin role rows exist.
 */
export async function resolveSonarAdminUserIds(contextUser: UserInfo): Promise<string[]> {
    try {
        const rv = new RunView();
        const appRoles = await rv.RunView<{ RoleID: string }>(
            {
                EntityName: APPLICATION_ROLES_ENTITY,
                ExtraFilter: `ApplicationID='${EscapeSQLString(SONAR_APPLICATION_ID)}' AND CanAdmin=1`,
                Fields: ["RoleID"],
                ResultType: "simple",
            },
            contextUser,
        );

        const roleIds = deduplicateUserIds(
            appRoles.Success ? (appRoles.Results ?? []).map((r) => r.RoleID) : [],
        );

        const userRoleFilter =
            roleIds.length > 0
                ? `RoleID IN (${roleIds.map((id) => `'${EscapeSQLString(id)}'`).join(",")})`
                : `Role IN ('Sonar Admin','Sonar Administrator','Administrator')`;

        const userRoles = await rv.RunView<{ UserID: string }>(
            {
                EntityName: USER_ROLES_ENTITY,
                ExtraFilter: userRoleFilter,
                Fields: ["UserID"],
                ResultType: "simple",
            },
            contextUser,
        );

        return deduplicateUserIds(
            userRoles.Success ? (userRoles.Results ?? []).map((r) => r.UserID) : [],
        );
    } catch (err: unknown) {
        LogError(
            `SonarNotificationService: failed to resolve Sonar admin recipients: ${err instanceof Error ? err.message : String(err)}`,
        );
        return [];
    }
}

/** Checks whether a notification's `ResourceConfiguration` belongs to `modelId` (or is unscoped). */
function matchesModelInResourceConfig(row: BaseEntity, modelId: string): boolean {
    const raw = row.Get("ResourceConfiguration");
    if (raw == null || raw === "") {
        return true;
    }
    try {
        const parsed = typeof raw === "string" ? (JSON.parse(raw) as Record<string, unknown>) : (raw as Record<string, unknown>);
        const rowModelId = typeof parsed?.modelId === "string" ? parsed.modelId : null;
        if (!rowModelId) {
            return true;
        }
        return rowModelId.trim().toLowerCase() === modelId.trim().toLowerCase();
    } catch {
        return true;
    }
}

/**
 * Process a `ScoreBandTransition` for Unified Inbox notifications:
 * 1. If the entity recovered out of a risk band into a healthy band, stamps `ActionCompletedAt`
 *    on open `Sonar: Score Band Transition` notifications for that entity & model FIRST.
 * 2. Dispatches `Sonar: Score Band Transition` to account/model owners and subscribers with
 *    `priority: 'High', needsAction: true` for risk bands or `priority: 'Normal', needsAction: false`
 *    for non-risk alertable transitions.
 */
export async function notifyScoreBandTransition(
    input: ScoreBandTransitionNotificationInput,
    contextUser: UserInfo,
): Promise<ScoreBandTransitionNotificationOutcome> {
    const decision = classifyBandTransition(input.fromBand, input.toBand, input.allBands);
    let notificationsStamped = 0;

    if (decision.shouldStampRecoveryCompleted) {
        notificationsStamped = await stampNotificationsActionCompleted(
            {
                resourceRecordId: input.anchorRecordId,
                notificationTypeId: SONAR_NOTIFICATION_TYPE_IDS.SCORE_BAND_TRANSITION,
                predicate: (row) => matchesModelInResourceConfig(row, input.modelId),
            },
            contextUser,
        );
    }

    if (!decision.shouldNotify) {
        return { decision, recipientsNotified: [], notificationsStamped };
    }

    const recipients = deduplicateUserIds([
        input.accountOwnerUserId,
        input.modelOwnerUserId,
        ...(input.subscriberUserIds ?? []),
    ]);
    const effectiveRecipients =
        recipients.length > 0 ? recipients : deduplicateUserIds([contextUser?.ID]);

    const fromLabel = input.fromBand?.label ?? "Unbanded";
    const toLabel = input.toBand?.label ?? "Unknown";
    const entityLabel = input.anchorDisplayName?.trim() || input.anchorRecordId;
    const scoreText =
        typeof input.normalizedScore === "number" && Number.isFinite(input.normalizedScore)
            ? ` (score ${Math.round(input.normalizedScore * 10) / 10})`
            : "";

    const title = decision.isRiskEntry
        ? `${input.modelName}: ${entityLabel} moved to ${toLabel}`
        : `${input.modelName}: ${entityLabel} transitioned to ${toLabel}`;

    const message = decision.isRiskEntry
        ? `${entityLabel} moved from ${fromLabel} to ${toLabel}${scoreText} in Sonar model "${input.modelName}" and requires attention.`
        : `${entityLabel} transitioned from ${fromLabel} to ${toLabel}${scoreText} in Sonar model "${input.modelName}".`;

    const resourceConfiguration = {
        modelId: input.modelId,
        modelName: input.modelName,
        anchorEntityId: input.anchorEntityId ?? null,
        anchorEntityName: input.anchorEntityName ?? null,
        anchorRecordId: input.anchorRecordId,
        transitionId: input.transitionId ?? null,
        recomputeRunId: input.recomputeRunId ?? null,
        fromBandId: input.fromBand?.id ?? null,
        fromBandLabel: fromLabel,
        toBandId: input.toBand?.id ?? null,
        toBandLabel: toLabel,
        direction: input.direction,
        normalizedScore: input.normalizedScore ?? null,
    };

    const recipientsNotified: string[] = [];
    for (const userId of effectiveRecipients) {
        const res = await sendUnifiedNotification(
            {
                userId,
                typeNameOrId: SONAR_NOTIFICATION_TYPES.SCORE_BAND_TRANSITION,
                title,
                message,
                priority: decision.priority,
                needsAction: decision.needsAction,
                resourceRecordId: input.anchorRecordId,
                resourceEntityName: input.anchorEntityName || SCORE_BAND_TRANSITIONS_ENTITY,
                sourceApplicationId: SONAR_APPLICATION_ID,
                resourceConfiguration,
                templateData: resourceConfiguration,
            },
            contextUser,
        );
        if (res?.success) {
            recipientsNotified.push(userId);
        }
    }

    return { decision, recipientsNotified, notificationsStamped };
}

/**
 * Notify the model owner and Sonar administrators when a `ScoreRecomputeRun` fails.
 * Always sent as `priority: 'High'`, `needsAction: true`, keyed on `resourceRecordId = modelId`
 * so a subsequent successful recompute run for the model auto-completes all open alerts.
 */
export async function notifyRecomputeRunFailed(
    input: RecomputeRunFailedNotificationInput,
    contextUser: UserInfo,
): Promise<RecomputeFailureNotificationOutcome> {
    const adminIds = await resolveSonarAdminUserIds(contextUser);
    const recipients = deduplicateUserIds([
        input.modelOwnerUserId,
        ...adminIds,
        ...(input.additionalRecipientUserIds ?? []),
    ]);
    const effectiveRecipients =
        recipients.length > 0 ? recipients : deduplicateUserIds([contextUser?.ID]);

    const title = `Sonar Recompute Failed: ${input.modelName}`;
    const message = `Score recompute run for model "${input.modelName}" failed: ${input.errorMessage}`;
    const resourceConfiguration = {
        source: "ScoreRecomputeRun",
        modelId: input.modelId,
        modelName: input.modelName,
        recomputeRunId: input.recomputeRunId ?? null,
        triggerType: input.triggerType ?? null,
        errorMessage: input.errorMessage,
    };

    const recipientsNotified: string[] = [];
    for (const userId of effectiveRecipients) {
        const res = await sendUnifiedNotification(
            {
                userId,
                typeNameOrId: SONAR_NOTIFICATION_TYPES.RECOMPUTE_RUN_FAILED,
                title,
                message,
                priority: "High",
                needsAction: true,
                resourceRecordId: input.modelId,
                resourceEntityName: SCORE_MODELS_ENTITY,
                sourceApplicationId: SONAR_APPLICATION_ID,
                resourceConfiguration,
                templateData: resourceConfiguration,
            },
            contextUser,
        );
        if (res?.success) {
            recipientsNotified.push(userId);
        }
    }

    return { recipientsNotified };
}

/**
 * Stamp `ActionCompletedAt` on open `Sonar: Recompute Run Failed` notifications for `modelId`
 * when a subsequent recompute run for that model succeeds.
 */
export async function stampRecomputeRunRecovered(
    modelId: string,
    contextUser: UserInfo,
): Promise<number> {
    return stampNotificationsActionCompleted(
        {
            resourceRecordId: modelId,
            notificationTypeId: SONAR_NOTIFICATION_TYPE_IDS.RECOMPUTE_RUN_FAILED,
        },
        contextUser,
    );
}

/**
 * Notify the model owner (if scoped), initiating user, and Sonar administrators when a
 * Sonar Factor Job (`SonarStartFactorJob`, `SonarRefineFactorAction`, or `SonarAuthorFactorAction`)
 * fails. Uses `Sonar: Recompute Run Failed` with `priority: 'High'`, `needsAction: true`.
 */
export async function notifyFactorJobFailed(
    input: FactorJobFailedNotificationInput,
    contextUser: UserInfo,
): Promise<RecomputeFailureNotificationOutcome> {
    const adminIds = await resolveSonarAdminUserIds(contextUser);
    const recipients = deduplicateUserIds([
        input.modelOwnerUserId,
        contextUser?.ID,
        ...adminIds,
        ...(input.additionalRecipientUserIds ?? []),
    ]);

    const label = input.description?.trim() || input.modelName?.trim() || input.jobKind;
    const title = `Sonar Factor Job Failed: ${label}`;
    const message = `Sonar ${input.jobKind.toLowerCase()} factor job (${label}) failed: ${input.errorMessage}`;

    const resourceRecordId =
        input.modelId ?? input.agentRunId ?? input.targetActionId ?? undefined;
    const resourceEntityName = input.modelId
        ? SCORE_MODELS_ENTITY
        : input.agentRunId
          ? AI_AGENT_RUNS_ENTITY
          : ACTIONS_ENTITY;

    const resourceConfiguration = {
        source: "FactorJob",
        jobKind: input.jobKind,
        description: input.description ?? null,
        agentRunId: input.agentRunId ?? null,
        targetActionId: input.targetActionId ?? null,
        modelId: input.modelId ?? null,
        modelName: input.modelName ?? null,
        errorMessage: input.errorMessage,
    };

    const recipientsNotified: string[] = [];
    for (const userId of recipients) {
        const res = await sendUnifiedNotification(
            {
                userId,
                typeNameOrId: SONAR_NOTIFICATION_TYPES.RECOMPUTE_RUN_FAILED,
                title,
                message,
                priority: "High",
                needsAction: true,
                resourceRecordId,
                resourceEntityName,
                sourceApplicationId: SONAR_APPLICATION_ID,
                resourceConfiguration,
                templateData: resourceConfiguration,
            },
            contextUser,
        );
        if (res?.success) {
            recipientsNotified.push(userId);
        }
    }

    return { recipientsNotified };
}

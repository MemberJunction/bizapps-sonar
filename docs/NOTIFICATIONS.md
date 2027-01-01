# Sonar Notifications & Unified Inbox Integration

BizApps Sonar integrates with the MemberJunction Unified Inbox through [`@memberjunction/notifications`](https://github.com/MemberJunction/MJ) (`NotificationEngine.Instance.SendNotification`). All server-side alerts route through `NotificationEngine` so user channel preferences, scoped notification configs, email branding (`WrapInBrandKit`), and Edge 10 Unified Inbox metadata (`priority`, `needsAction`, `resourceEntityName`, `sourceApplicationId`, `ActionCompletedAt`) apply consistently.

> **No Direct Table Writes:** Sonar never creates `MJ: User Notifications` records directly via `GetEntityObject('MJ: User Notifications')` or `NewEntity('MJ: User Notifications')`. Creation flows exclusively through `NotificationEngine.Instance.SendNotification(...)`.

---

## Notification Types

Shipped in [`metadata/notification-types/.sonar-notification-types.json`](../metadata/notification-types/.sonar-notification-types.json) (registered in [`metadata/.mj-sync.json`](../metadata/.mj-sync.json)):

| Type Name | Metadata ID | Trigger Event | Recipients | Default Priority (Legacy Numeric) | Default NeedsAction | Runtime Escalation | Default Channels (In-App / Email / SMS) | Icon & Color | Card Driver |
|---|---|---|---|---|---|---|---|---|---|
| **Sonar: Score Band Transition** | `84A43D4A-9239-47D6-BB19-2E2A12C1A8EB` | Persisted `ScoreBandTransition` during a completed `ScorePersister.write()` pass | Account/entity owner (if anchor has a `MJ: Users` owner FK) + `ScoreModel.OwnerUserID` + optional subscribers (deduplicated; falls back to `contextUser`) | `Normal` (`10`) | `false` | Risk/Critical/Terminal bands (`At Risk`, `Risk`, `Churn Risk`, `Critical`, `IsTerminal`, or highest severity `>= 3`) escalate to `priority: 'High'`, `needsAction: true`; non-risk alertable transitions send `priority: 'Normal'`, `needsAction: false` | In-App: `true`<br>Email: `true`<br>SMS: `false` | `fa-solid fa-satellite-dish`<br>`#D97706` | Standard |
| **Sonar: Recompute Run Failed** | `D61FDFC9-C4D1-44E2-B6CC-EBE296EEDC84` | `ScoreRecomputeRun` failure in `RecomputeOrchestrator.recompute()`, or `FactorJob` failure in `SonarStartFactorJobAction` / `SonarRefineFactorActionAction` / `SonarAuthorFactorAction` | `ScoreModel.OwnerUserID` + Sonar Admins (`MJ: Application Roles` where `CanAdmin = 1` on Sonar app `4F9477FB-BC8B-4CA9-A4FE-C0FB45496285`, plus initiating user for Factor Jobs; deduplicated) | `High` (`5`) | `true` | Always `priority: 'High'`, `needsAction: true` | In-App: `true`<br>Email: `true`<br>SMS: `false` | `fa-triangle-exclamation`<br>`#D32F2F` | Standard |

Both types set `AllowUserPreference: true`, `AutoExpireDays: 30`, and `WrapInBrandKit: true`.

---

## Risk-Band Escalation Rules

Band classification is implemented as pure, deterministic helpers (`isRiskBand`, `isHealthyBand`, `classifyBandTransition`) in [`packages/Engine/src/notifications/SonarNotificationService.ts`](../packages/Engine/src/notifications/SonarNotificationService.ts):

1. **Risk / Actionable Entry (`priority: 'High'`, `needsAction: true`):**
   - `ScoreBand.IsTerminal === true` (e.g., `Lapsed`), **or**
   - `ScoreBand.Label` matches risk/critical terms (`At Risk`, `At-Risk`, `Risk`, `Churn Risk`, `High Risk`, `Critical`, `Danger`, `Severe`, `Lapsed`, `Churned`, `Red`) — explicitly excluding positive labels like `Low Risk` or `No Risk`, **or**
   - Custom-labeled band with `Severity >= 3` at the worst severity in the band set (when not explicitly labeled Healthy/Neutral/Watch).
2. **Recovery to Healthy Band (`ActionCompletedAt` stamp + `priority: 'Normal'`, `needsAction: false`):**
   - `fromBand` is classified as a risk band **and** `toBand` is classified as a healthy band (`Healthy`, `Strong`, `Thriving`, `Good`, `Optimal`, `Low Risk`, or best severity in a multi-band set).
   - Open risk notifications for that `(anchorRecordId, modelId)` are stamped with `ActionCompletedAt` **before** dispatching the informational recovery notice.
3. **Non-Risk Alertable Transitions (`priority: 'Normal'`, `needsAction: false`):**
   - All other band changes (e.g., `Healthy -> Neutral`, `Healthy -> Watch`, `At Risk -> Neutral`, `Neutral -> Healthy`) emit an informational notification without requiring action.

---

## `ActionCompletedAt` Auto-Completion Hooks

Open actionable notifications are automatically resolved via `stampNotificationsActionCompleted(...)` (using `RunView` on `MJ: User Notifications` with `ResultType: 'entity_object'`, `EscapeSQLString`-escaped filters, `row.Set('ActionCompletedAt', now)`, and `row.Save()`). Errors are logged and swallowed so domain transactions and pre-Edge-10 schemas are never disrupted.

| Notification Type | `ResourceRecordID` Key | Resolution Trigger | Scope Guard | Source |
|---|---|---|---|---|
| **Sonar: Score Band Transition** | `anchorRecordId` (the scored entity's primary key) | Entity transitions out of a risk band into a healthy band during `ScorePersister.write()` | Filtered by `NotificationTypeID` (`84A43D4A-9239-47D6-BB19-2E2A12C1A8EB`) and `ResourceConfiguration.modelId === model.ID` so alerts from unrelated models remain open | [`SonarNotificationService.ts`](../packages/Engine/src/notifications/SonarNotificationService.ts), [`ScorePersister.ts`](../packages/Engine/src/orchestration/ScorePersister.ts) |
| **Sonar: Recompute Run Failed** | `model.ID` (`ScoreModelID`) | A subsequent `ScoreRecomputeRun` for the same model completes with `Status = 'Succeeded'` | Filtered by `NotificationTypeID` (`D61FDFC9-C4D1-44E2-B6CC-EBE296EEDC84`) and `ResourceRecordID = model.ID` | [`SonarNotificationService.ts`](../packages/Engine/src/notifications/SonarNotificationService.ts), [`RecomputeOrchestrator.ts`](../packages/Engine/src/orchestration/RecomputeOrchestrator.ts) |

---

## Deduplication & Boundary Rules

- **Recipient Deduplication:** All recipient lists (account owners, model owners, subscribers, initiating users, Sonar admins) are deduplicated case-insensitively via `deduplicateUserIds` before sending, ensuring one notification per user per event.
- **Cancelled Factor Jobs:** When a user intentionally cancels an in-flight Signal Studio factor job via `SonarCancelFactorJobAction` (`cancelRun`), the abort signal suppresses `Sonar: Recompute Run Failed` notifications.
- **Transient UI Toasts Boundary:** Client-side [`ToastService`](../packages/Angular/src/lib/custom/core/services/toast.service.ts) calls in `packages/Angular/` (`MJNotificationService.Instance.CreateSimpleNotification(...)`) are strictly ephemeral UI feedback for interactive actions (e.g., publishing a model snapshot, copying/saving in Model Builder) and are intentionally separate from persisted Unified Inbox notifications.
- **External Intervention Actions Boundary:** Sonar's action-layer interventions (Slack Webhook, Teams Webhook, HTTP Request, Send Single Message) remain explicit operator-configured automations and are not replaced by Unified Inbox notifications.
- **Client/Server Package Boundary:** `@memberjunction/notifications` is a server-only peer dependency of `@mj-biz-apps/sonar-engine` and is never imported by `@mj-biz-apps/sonar-entities` or `@mj-biz-apps/sonar-ng`.

---

## Source Links

- **Metadata:**
  - [`metadata/notification-types/.sonar-notification-types.json`](../metadata/notification-types/.sonar-notification-types.json)
  - [`metadata/notification-types/.mj-sync.json`](../metadata/notification-types/.mj-sync.json)
  - [`metadata/.mj-sync.json`](../metadata/.mj-sync.json)
- **Notification Service & `ActionCompletedAt` Helpers:**
  - [`packages/Engine/src/notifications/SonarNotificationService.ts`](../packages/Engine/src/notifications/SonarNotificationService.ts)
- **Triggers & Auto-Completion Hooks:**
  - [`packages/Engine/src/orchestration/ScorePersister.ts`](../packages/Engine/src/orchestration/ScorePersister.ts) (`Sonar: Score Band Transition` + healthy-band recovery stamping)
  - [`packages/Engine/src/orchestration/RecomputeOrchestrator.ts`](../packages/Engine/src/orchestration/RecomputeOrchestrator.ts) (`Sonar: Recompute Run Failed` + recompute-success recovery stamping)
  - [`packages/Actions/src/custom/actionsmith.shared.ts`](../packages/Actions/src/custom/actionsmith.shared.ts) (`fireActionSmithDetached` `onFailure` hook)
  - [`packages/Actions/src/custom/SonarStartFactorJobAction.ts`](../packages/Actions/src/custom/SonarStartFactorJobAction.ts) (commission job failure trigger)
  - [`packages/Actions/src/custom/SonarRefineFactorActionAction.ts`](../packages/Actions/src/custom/SonarRefineFactorActionAction.ts) (refine job failure trigger)
  - [`packages/Actions/src/custom/SonarAuthorFactorAction.ts`](../packages/Actions/src/custom/SonarAuthorFactorAction.ts) (synchronous author job failure trigger)
- **Client Toast Boundary (Unchanged):**
  - [`packages/Angular/src/lib/custom/core/services/toast.service.ts`](../packages/Angular/src/lib/custom/core/services/toast.service.ts)
- **Unit Tests:**
  - [`packages/Engine/src/__tests__/sonarNotifications.test.ts`](../packages/Engine/src/__tests__/sonarNotifications.test.ts)
  - [`packages/Engine/src/__tests__/recomputeOrchestratorNotifications.test.ts`](../packages/Engine/src/__tests__/recomputeOrchestratorNotifications.test.ts)
  - [`packages/Actions/src/__tests__/factorJobNotifications.test.ts`](../packages/Actions/src/__tests__/factorJobNotifications.test.ts)

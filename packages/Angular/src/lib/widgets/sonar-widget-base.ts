import { ChangeDetectorRef, Directive, EventEmitter, Input, Output, inject } from '@angular/core';
import { CompositeKey, Metadata, type IMetadataProvider, type UserInfo } from '@memberjunction/core';
import {
    BaseDashboardPart,
    type CompiledWidgetComponentInstance,
    type WidgetDiscoveryMetadata,
} from '@memberjunction/ng-dashboard-viewer';
import { NavigationService } from '@memberjunction/ng-shared';
import type { MetricTrend, PrimitiveTone } from '@memberjunction/ui-primitives-core';

/**
 * Widget host contract derived from {@link CompiledWidgetComponentInstance.WidgetHostProps}
 * via `@memberjunction/ng-dashboard-viewer`.
 */
export type SonarWidgetHostProps = NonNullable<CompiledWidgetComponentInstance['WidgetHostProps']>;
export type SonarWidgetSurface = SonarWidgetHostProps['surface'];
export type SonarWidgetSizeClass = SonarWidgetHostProps['sizeClass'];
export type SonarWidgetStandardSizeClass = Extract<
    SonarWidgetSizeClass,
    'sm' | 'md' | 'lg' | 'wide' | 'tall'
>;
export type SonarWidgetHostContext = SonarWidgetHostProps['hostContext'];
export type SonarWidgetJsonObject = Parameters<SonarWidgetHostProps['onSaveUserSettings']>[0];
export type SonarWidgetJsonValue = SonarWidgetJsonObject[string];
export type SonarWidgetSettingsSchema = NonNullable<SonarWidgetHostProps['settingsSchema']>;
export type SonarWidgetOpenRecordRequest = Parameters<SonarWidgetHostProps['onOpenRecord']>[0];
export type SonarWidgetInvokeActionRequest = Parameters<SonarWidgetHostProps['onInvokeAction']>[0];
export type SonarWidgetInvokeActionResult = Awaited<ReturnType<SonarWidgetHostProps['onInvokeAction']>>;
export type SonarWidgetNotifyRequest = Parameters<SonarWidgetHostProps['onNotify']>[0];
export type SonarPrimitiveTone = PrimitiveTone;
export type SonarMetricTrend = MetricTrend;

type WidgetHostProps = SonarWidgetHostProps;

/** Canonical Sonar application name and sourceApp identifier. */
export const SONAR_SOURCE_APP = 'Sonar';

/** Canonical MJ entity names queried by Sonar compiled dashboard widgets. */
export const SONAR_ENTITY_SCORE_BAND_TRANSITIONS = 'MJ_BizApps_Sonar: Score Band Transitions';
export const SONAR_ENTITY_SCORES = 'MJ_BizApps_Sonar: Scores';
export const SONAR_ENTITY_SCORE_MODELS = 'MJ_BizApps_Sonar: Score Models';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Extended discovery metadata exposed on compiled BizApps Sonar dashboard widgets.
 * Satisfies MJ's canonical {@link WidgetDiscoveryMetadata} for `DiscoverCompiledWidgets`
 * while providing catalog metadata (`id`, `title`, `description`, `category`, `icon`,
 * `sourceApp`, `kind`, `classRegistrationKey`, `supportedSurfaces`, and `defaultSpan`).
 */
export interface SonarWidgetDiscoveryMetadata extends WidgetDiscoveryMetadata {
    readonly id: string;
    readonly title: string;
    readonly description: string;
    readonly category: string;
    readonly icon: string;
    readonly sourceApp: typeof SONAR_SOURCE_APP;
    readonly kind: 'compiled-angular';
    readonly classRegistrationKey: string;
    readonly supportedSurfaces: readonly SonarWidgetSurface[];
    readonly defaultSizeClass: SonarWidgetStandardSizeClass;
    readonly defaultSpan: {
        readonly colSpan: number;
        readonly rowSpan: number;
    };
}

/**
 * Validates and single-quotes a UUID string for safe inclusion in a `RunView` `ExtraFilter`.
 */
export function quoteUuidLiteral(id: string): string {
    const trimmed = id.trim();
    if (!UUID_PATTERN.test(trimmed)) {
        throw new Error(`Invalid UUID parameter: '${id}'`);
    }
    return `'${trimmed}'`;
}

/**
 * Validates and single-quotes a string literal for safe inclusion in a `RunView` `IN (...)` filter.
 */
export function quoteSqlString(value: string): string {
    return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Normalizes a UUID/identifier for case-insensitive Map keying.
 */
export function normalizeSonarUuid(value: string | null | undefined): string {
    return value ? value.trim().toLowerCase() : '';
}

/**
 * Parses a Date or ISO timestamp string into epoch milliseconds, returning `0` when invalid.
 */
export function parseSonarTimestampMs(raw: Date | string | null | undefined): number {
    if (raw instanceof Date) {
        const ms = raw.getTime();
        return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof raw === 'string' && raw.trim().length > 0) {
        const parsed = new Date(raw).getTime();
        return Number.isFinite(parsed) ? parsed : 0;
    }
    return 0;
}

/**
 * Formats an epoch timestamp relative to `nowMs` for compact widget feeds.
 */
export function formatSonarRelativeTime(occurredMs: number, nowMs: number): string {
    if (occurredMs <= 0) {
        return 'Never';
    }
    const diffMs = Math.max(0, nowMs - occurredMs);
    const diffMinutes = Math.floor(diffMs / 60_000);
    if (diffMinutes < 1) {
        return 'Just now';
    }
    if (diffMinutes < 60) {
        return `${diffMinutes}m ago`;
    }
    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 24) {
        return `${diffHours}h ago`;
    }
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 30) {
        return `${diffDays}d ago`;
    }
    return new Date(occurredMs).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
    });
}

/**
 * Resolves a human-friendly display name for a scored anchor row, falling back to `fallbackId`.
 */
export function composeSonarAnchorDisplayName(
    row: Record<string, string | number | null>,
    nameField: string | null,
    fallbackId: string,
): string {
    const pick = (key: string): string | null => {
        const val = row[key];
        if (val == null) return null;
        const text = String(val).trim();
        return text.length > 0 ? text : null;
    };
    const first = pick('FirstName');
    const last = pick('LastName');
    if (first && last) {
        return `${first} ${last}`;
    }
    const named = nameField ? pick(nameField) : null;
    return named ?? first ?? last ?? pick('Name') ?? pick('Email') ?? fallbackId;
}

/**
 * Shared token-only stylesheet for compiled Sonar dashboard widgets.
 * Uses only semantic `--mj-*` CSS custom properties (zero hardcoded color literals or decorative left borders).
 */
export const SONAR_WIDGET_SHARED_STYLES = `
    :host {
        display: block;
        width: 100%;
        height: 100%;
        min-width: 0;
        box-sizing: border-box;
        font-family: var(--mj-font-family, inherit);
        color: var(--mj-text-primary);
    }

    .sonar-widget-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: var(--mj-space-2, 0.5rem);
        margin-bottom: var(--mj-space-2, 0.5rem);
    }

    .sonar-widget-compact .sonar-widget-header {
        margin-bottom: var(--mj-space-1-5, 0.375rem);
    }

    .sonar-widget-title-group {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--mj-space-0-5, 0.125rem);
        min-width: 0;
    }

    .sonar-widget-title-row {
        display: flex;
        align-items: center;
        gap: var(--mj-space-1-5, 0.375rem);
        min-width: 0;
    }

    .sonar-widget-title-icon {
        color: var(--mj-brand-primary);
        font-size: var(--mj-text-sm, 0.875rem);
        flex-shrink: 0;
    }

    .sonar-widget-title {
        margin: 0;
        font-size: var(--mj-text-sm, 0.875rem);
        font-weight: var(--mj-font-semibold, 600);
        color: var(--mj-text-primary);
        line-height: var(--mj-leading-tight, 1.25);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .sonar-widget-subtitle {
        font-size: var(--mj-text-xs, 0.75rem);
        color: var(--mj-text-secondary);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .sonar-widget-header-actions {
        display: flex;
        align-items: center;
        gap: var(--mj-space-1-5, 0.375rem);
        flex-shrink: 0;
    }

    .sonar-widget-icon-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--mj-control-height-xs, 1.75rem);
        height: var(--mj-control-height-xs, 1.75rem);
        border: 1px solid var(--mj-border-default);
        border-radius: var(--mj-radius-sm, 0.25rem);
        background: var(--mj-bg-surface);
        color: var(--mj-text-secondary);
        cursor: pointer;
        padding: 0;
        transition: background var(--mj-transition-fast, 150ms ease), color var(--mj-transition-fast, 150ms ease);
    }

    .sonar-widget-icon-btn:hover:not(:disabled) {
        background: var(--mj-bg-surface-hover);
        color: var(--mj-text-primary);
    }

    .sonar-widget-icon-btn:disabled {
        opacity: 0.55;
        cursor: default;
    }

    .sonar-widget-btn {
        display: inline-flex;
        align-items: center;
        gap: var(--mj-space-1, 0.25rem);
        border: 1px solid var(--mj-border-default);
        border-radius: var(--mj-radius-sm, 0.25rem);
        background: var(--mj-bg-surface);
        color: var(--mj-text-primary);
        font-size: var(--mj-text-xs, 0.75rem);
        font-weight: var(--mj-font-medium, 500);
        padding: var(--mj-space-1, 0.25rem) var(--mj-space-2-5, 0.625rem);
        cursor: pointer;
        white-space: nowrap;
        flex-shrink: 0;
    }

    .sonar-widget-btn:hover {
        background: var(--mj-bg-surface-hover);
    }

    .sonar-widget-skeleton-list {
        display: flex;
        flex-direction: column;
        gap: var(--mj-space-2, 0.5rem);
    }

    .sonar-widget-skeleton-row {
        height: 2.25rem;
        border-radius: var(--mj-radius-sm, 0.25rem);
        background: var(--mj-bg-surface-sunken);
        opacity: 0.8;
    }

    .sonar-widget-compact .sonar-widget-skeleton-row {
        height: 1.75rem;
    }

    @media (max-width: 640px) {
        .sonar-widget-subtitle {
            white-space: normal;
        }
    }
`;

/**
 * Shared abstract base class for compiled Sonar dashboard widgets.
 * Extends {@link BaseDashboardPart} and implements both {@link SonarWidgetHostProps}
 * (`WidgetHostProps`) and {@link CompiledWidgetComponentInstance} for P13 ClassFactory hosts.
 */
@Directive()
export abstract class BaseSonarWidgetComponent
    extends BaseDashboardPart
    implements WidgetHostProps, CompiledWidgetComponentInstance
{
    private readonly navigationService = inject(NavigationService, { optional: true });
    private _widgetHostProps: WidgetHostProps | null = null;
    private hasInitialized = false;
    protected isDestroyed = false;

    @Input() public componentRole: 'widget' = 'widget';
    @Input() public surface: SonarWidgetSurface = 'dashboard';
    @Input() public placementId = '';
    @Input() public sizeClass: SonarWidgetSizeClass = 'md';
    @Input() public hostContext: SonarWidgetHostContext = {};
    @Input() public userSettings: Readonly<SonarWidgetJsonObject> = {};
    @Input() public settingsSchema?: SonarWidgetSettingsSchema;

    @Input() public onOpenRecord: (request: SonarWidgetOpenRecordRequest) => void | Promise<void> = () =>
        undefined;
    @Input() public onInvokeAction: (
        request: SonarWidgetInvokeActionRequest,
    ) => Promise<SonarWidgetInvokeActionResult> = async () => ({
        success: false,
        message: 'No action host handler attached.',
    });
    @Input() public onNotify: (request: SonarWidgetNotifyRequest) => void = () => undefined;
    @Input() public onSaveUserSettings: (settings: SonarWidgetJsonObject) => Promise<void> | void = () =>
        undefined;

    @Input() public UserStateScope: string | null = null;
    @Output() public UserSettingsChanged: EventEmitter<SonarWidgetJsonObject> = new EventEmitter<SonarWidgetJsonObject>();

    /**
     * Unified P13 host contract bound by `ComponentPartComponent`. Syncs `surface`, `placementId`,
     * `sizeClass`, `hostContext`, `userSettings`, `settingsSchema`, and upward intent callbacks.
     */
    @Input()
    public set WidgetHostProps(value: WidgetHostProps | null) {
        this._widgetHostProps = value;
        if (value) {
            this.componentRole = value.componentRole;
            this.surface = value.surface;
            this.placementId = value.placementId;
            this.sizeClass = value.sizeClass;
            this.hostContext = value.hostContext;
            this.userSettings = value.userSettings;
            if (value.settingsSchema) {
                this.settingsSchema = value.settingsSchema;
            }
            this.onOpenRecord = value.onOpenRecord;
            this.onInvokeAction = value.onInvokeAction;
            this.onNotify = value.onNotify;
            this.onSaveUserSettings = value.onSaveUserSettings;
            if (this.hasInitialized && !this.isDestroyed) {
                void this.loadContent();
            }
        }
    }
    public get WidgetHostProps(): WidgetHostProps | null {
        return this._widgetHostProps;
    }

    constructor() {
        super(inject(ChangeDetectorRef));
    }

    /** True when hosted on a compact surface (`desktop-widget`, `tray`, `companion`, `sm`, or `hostContext.isCompact`). */
    public get IsCompactSurface(): boolean {
        return (
            this.surface === 'desktop-widget' ||
            this.surface === 'tray' ||
            this.surface === 'companion' ||
            this.sizeClass === 'sm' ||
            this.hostContext?.isCompact === true
        );
    }

    protected override initialize(): void {
        this.hasInitialized = true;
        // Defer async RunViews kick-off out of synchronous ngOnInit to prevent NG0100.
        queueMicrotask(() => {
            if (!this.isDestroyed) {
                void this.loadContent();
            }
        });
    }

    protected override cleanup(): void {
        this.isDestroyed = true;
    }

    protected resolveProvider(): IMetadataProvider | null {
        if (this.Provider) {
            return this.Provider;
        }
        try {
            return Metadata.Provider ?? null;
        } catch {
            return null;
        }
    }

    /**
     * Checks whether the current user can read `entityName` on `provider`.
     * Degrades cleanly to `true` when lightweight unit-test providers omit `Entities` metadata.
     */
    protected canReadEntity(
        provider: IMetadataProvider | null | undefined,
        entityName: string,
        user?: UserInfo,
    ): boolean {
        if (!provider) {
            return false;
        }
        const entities = Array.isArray(provider.Entities) ? provider.Entities : [];
        if (entities.length === 0) {
            return true;
        }
        const entityInfo =
            typeof provider.EntityByName === 'function'
                ? provider.EntityByName(entityName)
                : entities.find((e) => e.Name === entityName);
        if (!entityInfo) {
            return false;
        }
        if (typeof entityInfo.GetUserPermisions === 'function') {
            const perms = entityInfo.GetUserPermisions(user ?? provider.CurrentUser);
            if (perms && perms.CanRead === false) {
                return false;
            }
        }
        return true;
    }

    protected readSettingString(key: string): string | null {
        const candidates: Array<SonarWidgetJsonValue | undefined> = [
            this._widgetHostProps?.userSettings?.[key],
            this.userSettings?.[key],
            this.readPanelPropValue(key),
        ];
        for (const candidate of candidates) {
            if (typeof candidate === 'string' && candidate.trim().length > 0) {
                return candidate.trim();
            }
        }
        return null;
    }

    protected readSettingBoolean(key: string, fallback: boolean): boolean {
        const candidates: Array<SonarWidgetJsonValue | undefined> = [
            this._widgetHostProps?.userSettings?.[key],
            this.userSettings?.[key],
            this.readPanelPropValue(key),
        ];
        for (const candidate of candidates) {
            if (typeof candidate === 'boolean') {
                return candidate;
            }
        }
        return fallback;
    }

    protected resolveMaxItems(defaultMax: number, fallbackInput: number, maxCap: number): number {
        const candidates: Array<SonarWidgetJsonValue | number | undefined> = [
            this._widgetHostProps?.userSettings?.['maxItems'],
            this.userSettings?.['maxItems'],
            this.readPanelPropValue('maxItems'),
            fallbackInput,
        ];
        for (const candidate of candidates) {
            if (typeof candidate === 'number' && Number.isInteger(candidate) && candidate >= 1) {
                return Math.min(candidate, maxCap);
            }
        }
        return Math.min(defaultMax, maxCap);
    }

    private readPanelPropValue(key: string): SonarWidgetJsonValue | undefined {
        const config = this.Panel?.config;
        if (!config || typeof config !== 'object') {
            return undefined;
        }
        const props = config['props'];
        if (!props || typeof props !== 'object' || Array.isArray(props)) {
            return undefined;
        }
        return (props as Record<string, SonarWidgetJsonValue>)[key];
    }

    /**
     * Routes an upward open-record intent via `BaseDashboardPart.NavigationRequested`,
     * `WidgetHostProps.onOpenRecord`, `NavigationService`, or `onOpenRecord`.
     */
    protected openEntityRecord(entityName: string, recordId: string): void {
        const trimmedId = recordId.trim();
        if (!trimmedId) {
            return;
        }
        if (this.Panel && this.NavigationRequested.observers.length > 0) {
            this.RequestOpenEntityRecord(entityName, trimmedId, 'view');
            return;
        }
        const request: SonarWidgetOpenRecordRequest = {
            entityName,
            primaryKey: [{ fieldName: 'ID', value: trimmedId }],
            openMode: 'default',
        };
        if (this._widgetHostProps?.onOpenRecord) {
            void this._widgetHostProps.onOpenRecord(request);
            return;
        }
        if (this.navigationService) {
            this.navigationService.OpenEntityRecord(entityName, CompositeKey.FromID(trimmedId));
            return;
        }
        void this.onOpenRecord(request);
    }
}

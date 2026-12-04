import {
    DatasetResultType,
    DatasetStatusResultType,
    EntityInfo,
    EntityRecordNameResult,
    ILocalStorageProvider,
    IMetadataProvider,
    InMemoryLocalStorageProvider,
    PotentialDuplicateResponse,
    ProviderBase,
    ProviderType,
    RecordDependency,
    RecordMergeResult,
    RunQueryResult,
    RunViewParams,
    RunViewResult,
    ScoredCandidate,
    TransactionGroupBase,
    UserInfo,
} from '@memberjunction/core';

export type StubRunViewValue = string | number | boolean | Date | null | undefined;
export type StubRunViewRow = Record<string, StubRunViewValue>;

export type RunViewsBatchHandler = (
    params: RunViewParams[],
) => Promise<RunViewResult<StubRunViewRow>[]>;

/**
 * Lightweight in-memory `ProviderBase` test double for `@mj-biz-apps/sonar-ng` widget unit and DOM specs.
 * Avoids importing private `@memberjunction/ng-test-utils` so specs remain self-contained in strict pnpm CI.
 */
export class StubSonarWidgetProvider extends ProviderBase {
    private readonly fakeUser: UserInfo;
    private readonly localStorage = new InMemoryLocalStorageProvider();
    private readonly runViewsHandler: RunViewsBatchHandler;
    private readonly fakeEntities: EntityInfo[];
    public readonly RecordedBatches: RunViewParams[][] = [];

    public constructor(
        runViewsHandler: RunViewsBatchHandler,
        entities: EntityInfo[] = [],
        userId = 'user-sonar-1',
    ) {
        super();
        this.fakeUser = new UserInfo(undefined, {
            ID: userId,
            Name: 'Sonar Operator',
            Email: 'ops@sonar.local',
        });
        this.runViewsHandler = runViewsHandler;
        this.fakeEntities = entities;
    }

    protected get AllowRefresh(): boolean {
        return false;
    }

    public get ProviderType(): ProviderType {
        return 'Network';
    }

    public get DatabaseConnection(): Record<string, never> {
        return {};
    }

    public get InstanceConnectionString(): string {
        return 'stub://sonar-alerts-widget-test';
    }

    public get LocalStorageProvider(): ILocalStorageProvider {
        return this.localStorage;
    }

    protected get Metadata(): IMetadataProvider {
        return this;
    }

    public override get CurrentUser(): UserInfo {
        return this.fakeUser;
    }

    public override get Entities(): EntityInfo[] {
        return this.fakeEntities;
    }

    public override EntityByName(entityName: string): EntityInfo {
        if (this.fakeEntities.length > 0) {
            const found = this.fakeEntities.find(
                (e) => e.Name.trim().toLowerCase() === entityName.trim().toLowerCase(),
            );
            if (found) {
                return found;
            }
        }
        return new EntityInfo({ ID: `stub-${entityName}`, Name: entityName });
    }

    protected async GetCurrentUser(): Promise<UserInfo> {
        return this.fakeUser;
    }

    protected async InternalGetEntityRecordName(): Promise<string> {
        return '';
    }

    protected async InternalGetEntityRecordNames(): Promise<EntityRecordNameResult[]> {
        return [];
    }

    public async GetRecordFavoriteStatus(): Promise<boolean> {
        return false;
    }

    public async SetRecordFavoriteStatus(): Promise<void> {}

    protected async InternalRunView<T = StubRunViewRow>(params: RunViewParams): Promise<RunViewResult<T>> {
        const [first] = await this.InternalRunViews<T>([params]);
        return first;
    }

    protected async InternalRunViews<T = StubRunViewRow>(
        params: RunViewParams[],
    ): Promise<RunViewResult<T>[]> {
        this.RecordedBatches.push(params);
        const results = await this.runViewsHandler(params);
        return results.map((res) => ({
            ...res,
            Results: res.Results as T[],
        }));
    }

    protected async InternalRunQuery(): Promise<RunQueryResult> {
        return {
            Success: true,
            Results: [],
            RowCount: 0,
            TotalRowCount: 0,
            ExecutionTime: 0,
            ErrorMessage: '',
            QueryID: '',
            QueryName: '',
        };
    }

    protected async InternalRunQueries(): Promise<RunQueryResult[]> {
        return [];
    }

    protected async searchEntitiesSemanticPass(): Promise<ScoredCandidate[]> {
        return [];
    }

    protected async InternalExecuteQueryFromSpec(): Promise<RunQueryResult> {
        throw new Error('Not supported in stub provider.');
    }

    public async GetRecordDependencies(): Promise<RecordDependency[]> {
        return [];
    }

    public async GetRecordDuplicates(): Promise<PotentialDuplicateResponse> {
        return new PotentialDuplicateResponse();
    }

    public async MergeRecords(): Promise<RecordMergeResult> {
        return new RecordMergeResult();
    }

    public async GetDatasetByName(): Promise<DatasetResultType> {
        throw new Error('Not supported in stub provider.');
    }

    public async GetDatasetStatusByName(): Promise<DatasetStatusResultType> {
        throw new Error('Not supported in stub provider.');
    }

    public async CreateTransactionGroup(): Promise<TransactionGroupBase> {
        throw new Error('Not supported in stub provider.');
    }
}

export function makeOkRunViewResult<T>(rows: T[]): RunViewResult<T> {
    return {
        Success: true,
        Results: rows,
        RowCount: rows.length,
        TotalRowCount: rows.length,
        ExecutionTime: 1,
        ErrorMessage: '',
    };
}

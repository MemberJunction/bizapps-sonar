/**
 * Sonar Angular Bootstrap
 *
 * Client-side bootstrap package for the Sonar Open App.
 * Imports all entity classes and form components to ensure @RegisterClass
 * decorators fire and components are available to MJ's class factory.
 */

// Import entity package to trigger @RegisterClass decorators for entity subclasses
import '@mj-biz-apps/sonar-entities';

// Import generated form components (triggers @RegisterClass for form components)
import './lib/generated/generated-forms.module';

// Import custom form components (must come AFTER generated to override via @RegisterClass priority)
import './lib/custom/custom-forms.module';

// Import pluggable dashboard widgets (triggers @RegisterClass(BaseDashboardPart, ...))
import { LoadSonarActiveAlertsWidget } from './lib/widgets/sonar-active-alerts-widget.component';
import { LoadSonarSignalHealthWidget } from './lib/widgets/sonar-signal-health-widget.component';
import { LoadSonarPortfolioHealthWidget } from './lib/widgets/sonar-portfolio-health-widget.component';
import { LoadSonarActiveModelsWidget } from './lib/widgets/sonar-active-models-widget.component';
import { LoadSonarRecentMoversWidget } from './lib/widgets/sonar-recent-movers-widget.component';
import { LoadMJCharts } from '@memberjunction/ng-charts';

// Import class registrations manifest
import { CLASS_REGISTRATIONS } from './lib/generated/class-registrations-manifest';

// Re-export for consumers
export { CLASS_REGISTRATIONS } from './lib/generated/class-registrations-manifest';
export { GeneratedFormsModule } from './lib/generated/generated-forms.module';
export { CustomFormsModule } from './lib/custom/custom-forms.module';
export * from './lib/widgets/index';
// Record-level scores for any anchor entity — downstream apps wrap it in a form-panel contribution.
export { SonarRecordScoresComponent } from './lib/custom/features/record-scores/sonar-record-scores.component';

/**
 * Bootstrap function called during MJExplorer initialization.
 * Static imports above handle all registration.
 */
export function LoadSonarClient(): void {
    LoadMJCharts();
    LoadSonarActiveAlertsWidget();
    LoadSonarSignalHealthWidget();
    LoadSonarPortfolioHealthWidget();
    LoadSonarActiveModelsWidget();
    LoadSonarRecentMoversWidget();
}

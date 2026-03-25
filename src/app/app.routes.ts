import { Routes } from '@angular/router';
import { VibrationDiagnosticSuiteComponent } from './pages/vibration-diagnostic-suite/vibration-diagnostic-suite.component';

export const routes: Routes = [
  { path: '', component: VibrationDiagnosticSuiteComponent },
  { path: 'spectral', component: VibrationDiagnosticSuiteComponent }
];

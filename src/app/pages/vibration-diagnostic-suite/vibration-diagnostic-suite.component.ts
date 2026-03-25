import { Component, OnInit, OnDestroy, ChangeDetectionStrategy, ChangeDetectorRef, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SpectralStateService } from '../../services/spectral-state.service';
import { TrendDataService } from '../../services/trend-data.service';
import { Sensor, WaveformResponse } from '../../models/spectral.models';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { SensorTreePanelComponent } from '../../components/sensor-tree-panel/sensor-tree-panel.component';
import { SpectrumHeaderComponent } from '../../components/spectrum-header/spectrum-header.component';
import { TrendChartComponent } from '../../components/trend-chart/trend-chart.component';
import { TimeWaveformChartComponent } from '../../components/time-waveform-chart/time-waveform-chart.component';
import { FFTChartComponent } from '../../components/fft-chart/fft-chart.component';

@Component({
  selector: 'app-vibration-diagnostic-suite',
  standalone: true,
  imports: [
    CommonModule,
    SensorTreePanelComponent,
    SpectrumHeaderComponent,
    TrendChartComponent,
    TimeWaveformChartComponent,
    FFTChartComponent
  ],
  templateUrl: './vibration-diagnostic-suite.component.html',
  styleUrls: ['./vibration-diagnostic-suite.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class VibrationDiagnosticSuiteComponent implements OnInit, OnDestroy {
  @ViewChild('waveformSection') waveformSection!: ElementRef;
  
  selectedSensor: (Sensor & { displayName: string }) | null = null;
  waveformData: WaveformResponse | null = null;
  waveformLoading = false;
  waveformError: string | null = null;
  showTimeWaveform = false;
  sidebarOpen = true;

  private destroy$ = new Subject<void>();

  constructor(
    private state: SpectralStateService,
    private trendDataService: TrendDataService,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit() {
    // Ensure default graph parameter is RMS on initial load
    this.state.selectedParameters$.next(['rms']);
    
    // Subscribe to sensors list and selected sensor ID to build selectedSensor object
    this.state.sensors$.pipe(takeUntil(this.destroy$)).subscribe(sensors => {
      const selectedId = this.state.selectedSensorId$.getValue();
      if (selectedId && sensors.length > 0) {
        const sensor = sensors.find(s => s.sensorId === selectedId);
        if (sensor) {
          this.selectedSensor = {
            ...sensor,
            displayName: sensor.displayName || sensor.sensorName || sensor.sensorId
          };
          this.cdr.markForCheck();
        }
      }
    });

    this.state.selectedSensorId$.pipe(takeUntil(this.destroy$)).subscribe(selectedId => {
      const sensors = this.state.sensors$.getValue();
      if (selectedId && sensors.length > 0) {
        const sensor = sensors.find(s => s.sensorId === selectedId);
        if (sensor) {
          this.selectedSensor = {
            ...sensor,
            displayName: sensor.displayName || sensor.sensorName || sensor.sensorId
          };
          this.cdr.markForCheck();
        }
      }
    });

    // Subscribe to waveform data to show/hide waveform analysis section
    this.state.waveformData$.pipe(takeUntil(this.destroy$)).subscribe(waveformData => {
      this.waveformData = waveformData;
      if (waveformData) {
        this.showTimeWaveform = false;
      }
      this.cdr.markForCheck();
      
      // Auto-scroll to waveform section when data is loaded
      if (waveformData) {
        setTimeout(() => {
          if (this.waveformSection) {
            this.waveformSection.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }, 100);
      }
    });

    // Subscribe to waveform loading state
    this.state.waveformLoading$.pipe(takeUntil(this.destroy$)).subscribe(loading => {
      this.waveformLoading = loading;
      this.cdr.markForCheck();
    });

    // Subscribe to waveform error state
    this.state.waveformError$.pipe(takeUntil(this.destroy$)).subscribe(error => {
      this.waveformError = error;
      this.cdr.markForCheck();
    });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  toggleSidebar() {
    this.sidebarOpen = !this.sidebarOpen;
    // Let CSS transition complete before forcing Plotly to recalculate chart sizes.
    setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
    }, 350);
  }

  toggleTimeWaveform() {
    this.showTimeWaveform = !this.showTimeWaveform;
    this.cdr.markForCheck();
  }
}

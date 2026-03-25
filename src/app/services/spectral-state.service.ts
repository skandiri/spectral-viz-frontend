import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { TrendChartPayload, Sensor, WaveformResponse, TimeRange, CustomDateRange } from '../models/spectral.models';

@Injectable({ providedIn: 'root' })
export class SpectralStateService {

  // Sensor selection
  selectedSensorId$ = new BehaviorSubject<string | null>(null);

  // Header toggles
  signalType$ = new BehaviorSubject<'velocity' | 'acceleration'>('acceleration');
  selectedAxis$ = new BehaviorSubject<'horiz' | 'vert' | 'axial'>('vert');
  selectedParameters$ = new BehaviorSubject<string[]>(['rms']);
  timeRange$ = new BehaviorSubject<TimeRange>('7d');
  customDateRange$ = new BehaviorSubject<CustomDateRange | null>(null);

  // Trend data
  trendChartPayload$ = new BehaviorSubject<TrendChartPayload>({
    dataPoints: [],
    metricConfigs: [],
    signalType: 'acceleration',
    timeRange: '7d',
  });
  trendLoading$ = new BehaviorSubject<boolean>(false);

  // Waveform data
  waveformData$ = new BehaviorSubject<WaveformResponse | null>(null);
  waveformLoading$ = new BehaviorSubject<boolean>(false);
  waveformError$ = new BehaviorSubject<string | null>(null);

  // Sensors list
  sensors$ = new BehaviorSubject<Sensor[]>([]);

  // Convenience methods
  setSignalType(type: 'velocity' | 'acceleration') {
    this.signalType$.next(type);
  }

  setSelectedAxis(axis: 'horiz' | 'vert' | 'axial') {
    this.selectedAxis$.next(axis);
  }

  selectSensor(sensorId: string) {
    this.selectedSensorId$.next(sensorId);
    this.waveformData$.next(null);
    this.waveformError$.next(null);
  }

  toggleParameter(paramId: string) {
    const current = this.selectedParameters$.value;
    if (current.includes(paramId)) {
      const filtered = current.filter(p => p !== paramId);
      this.selectedParameters$.next(filtered.length > 0 ? filtered : ['rms']);
    } else {
      this.selectedParameters$.next([...current, paramId]);
    }
  }

  setTimeRange(range: TimeRange) {
    this.timeRange$.next(range);
  }

  setCustomDateRange(range: CustomDateRange | null) {
    this.customDateRange$.next(range);
  }
}

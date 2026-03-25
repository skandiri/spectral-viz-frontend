import { Injectable, OnDestroy } from '@angular/core';
import { Subject, combineLatest, of } from 'rxjs';
import { takeUntil, filter, debounceTime, switchMap, catchError, map } from 'rxjs/operators';
import { SpectralApiService } from './spectral-api.service';
import { SpectralStateService } from './spectral-state.service';
import { MetricConfigService } from './metric-config.service';
import { TrendChartPayload, TimeRange } from '../models/spectral.models';

@Injectable({ providedIn: 'root' })
export class TrendDataService implements OnDestroy {
  private destroy$ = new Subject<void>();

  private toEpochMs(value: unknown): number | null {
    if (value == null) return null;
    if (typeof value === 'number') {
      return value > 10_000_000_000 ? value : value * 1000;
    }
    const parsed = new Date(String(value)).getTime();
    return Number.isFinite(parsed) ? parsed : null;
  }

  private getDurationMs(range: Exclude<TimeRange, 'custom'>): number {
    const durationMsByRange = {
      '7d': 7 * 24 * 60 * 60 * 1000,
      '30d': 30 * 24 * 60 * 60 * 1000,
      '60d': 60 * 24 * 60 * 60 * 1000,
      '90d': 90 * 24 * 60 * 60 * 1000,
    } as const;
    return durationMsByRange[range];
  }

  private normalizeMetricAliases(values: Record<string, number | null>): Record<string, number | null> {
    const normalized = { ...values };

    Object.keys(values).forEach(key => {
      if (key.startsWith('peakPeak')) {
        const canonicalKey = key.replace('peakPeak', 'peakToPeak');
        if (normalized[canonicalKey] == null && normalized[key] != null) {
          normalized[canonicalKey] = normalized[key];
        }
      }

      if (key.startsWith('peakToPeak')) {
        const aliasKey = key.replace('peakToPeak', 'peakPeak');
        if (normalized[aliasKey] == null && normalized[key] != null) {
          normalized[aliasKey] = normalized[key];
        }
      }
    });

    return normalized;
  }

  constructor(
    private api: SpectralApiService,
    private state: SpectralStateService,
    private metricConfig: MetricConfigService
  ) {
    this.setupTrendFetching();
  }

  private setupTrendFetching() {
    combineLatest([
      this.state.selectedSensorId$,
      this.state.signalType$,
      this.state.selectedAxis$,
      this.state.selectedParameters$,
      this.state.timeRange$,
      this.state.customDateRange$,
    ]).pipe(
      takeUntil(this.destroy$),
      filter(([sensorId]) => sensorId !== null),
      debounceTime(150),
      switchMap(([sensorId, signalType, axis, params, range, customDateRange]) => {
        this.state.trendLoading$.next(true);
        const metricKeys = this.metricConfig.getMetricKeys(signalType, axis, params);
        const metricsQuery = Array.from(new Set(metricKeys.flatMap(m => {
          if (m.key.startsWith('peakToPeak')) {
            return [m.key, m.key.replace('peakToPeak', 'peakPeak')];
          }
          return [m.key];
        })));
        const nowMs = Date.now();

        const resolvedRange: Exclude<TimeRange, 'custom'> =
          range === 'custom' ? '90d' : range;
        const endMs = range === 'custom' && customDateRange
          ? customDateRange.endMs
          : nowMs;
        const activeRange: [number, number] = range === 'custom' && customDateRange
          ? [customDateRange.startMs, customDateRange.endMs]
          : [endMs - this.getDurationMs(resolvedRange), endMs];

        return this.api.getTrendData(sensorId!, metricsQuery, resolvedRange, endMs).pipe(
          map(response => {
            const normalizedPoints = (response.dataPoints || []).map(point => ({
              ...point,
              values: this.normalizeMetricAliases(point.values || {}),
            }));

            const rangeFilteredPoints = normalizedPoints.filter(point => {
              const tsMs = this.toEpochMs(point.timestamp);
              return tsMs != null && tsMs >= activeRange[0] && tsMs <= activeRange[1];
            });

            const minAllowedMs = activeRange[0];
            const maxAllowedMs = activeRange[1];
            const outOfRangeCount = normalizedPoints.reduce((count, point) => {
              const tsMs = this.toEpochMs(point.timestamp);
              if (tsMs == null) return count;
              return tsMs < minAllowedMs || tsMs > maxAllowedMs ? count + 1 : count;
            }, 0);
            if (outOfRangeCount > 0) {
              console.warn(
                `[TrendDataService] Received ${outOfRangeCount} out-of-range point(s).`,
                {
                  sensorId,
                  range,
                  customDateRange,
                  rangeRequest: resolvedRange,
                  endMs,
                  minAllowedMs,
                  maxAllowedMs,
                  totalPoints: normalizedPoints.length,
                }
              );
            }

            return {
              dataPoints: rangeFilteredPoints,
              metricConfigs: metricKeys,
              signalType,
              timeRange: range,
              activeRangeMs: activeRange,
            } as TrendChartPayload;
          }),
          catchError(err => {
            this.state.trendLoading$.next(false);
            return of({
              dataPoints: [],
              metricConfigs: metricKeys,
              signalType,
              timeRange: range,
              activeRangeMs: activeRange,
            } as TrendChartPayload);
          })
        );
      }),
    ).subscribe(payload => {
      this.state.trendChartPayload$.next(payload);
      this.state.trendLoading$.next(false);
    });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }
}

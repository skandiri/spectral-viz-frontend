import {
  Component, OnInit, OnDestroy, ChangeDetectorRef,
  ElementRef, AfterViewInit, ViewChild, NgZone
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { PlotlyComponent } from 'angular-plotly.js';
import { SpectralStateService } from '../../services/spectral-state.service';
import { SpectralApiService } from '../../services/spectral-api.service';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { TrendChartPayload, TrendDataPoint, TimeRange } from '../../models/spectral.models';
import { PLOTLY_CHART_CONFIG } from '../../utils/plotly-config';

@Component({
  selector: 'app-trend-chart',
  standalone: true,
  imports: [CommonModule, PlotlyComponent],
  templateUrl: './trend-chart.component.html',
  styleUrls: ['./trend-chart.component.scss'],
})
export class TrendChartComponent implements OnInit, OnDestroy, AfterViewInit {
  @ViewChild('chartWrapper') chartWrapper!: ElementRef;
  @ViewChild('rangeTrack') rangeTrack!: ElementRef<HTMLDivElement>;

  traces: any[] = [];
  revision = 0;
  chartTitle = 'Vibration Trend (Vertical)';
  rangeStartIndex = 0;
  rangeEndIndex = 0;
  maxDataIndex = 0;
  minRangePoints = 1;

  // Custom tooltip state
  tooltipVisible = false;
  tooltipX = 0;
  tooltipY = 0;
  tooltipTime = '';
  tooltipRows: { label: string; value: string; color: string }[] = [];

  // Store latest payload for tooltip data lookup
  private lastPayload: TrendChartPayload | null = null;
  private plotElement: any = null;
  private selectedTimestampMs: number | null = null;
  private homeXRange: [number, number] | null = null;
  private sliderDataPoints: TrendDataPoint[] = [];
  private homeLayoutSnapshot: any = null;
  private homeTracesSnapshot: any[] = [];
  private dragState: { startX: number; startIndex: number; endIndex: number } | null = null;

  layout: any = {
    xaxis: {
      type: 'date',
      tickformat: '%b %d %H:%M',
      tickangle: 0,
      tickfont: { size: 12 },
      ticklabelposition: 'outside bottom',
      ticklabeloverflow: 'allow',
      automargin: true,
      gridcolor: '#F0F0F0',
      showline: true,
      linewidth: 2,
      linecolor: '#2C3E6B',
      mirror: false,
      showspikes: false,
    },
    yaxis: {
      title: { text: 'Vibration (g)' },
      side: 'left',
      rangemode: 'normal',
      automargin: true,
      gridcolor: '#F0F0F0',
      showline: true,
      linewidth: 2,
      linecolor: '#2C3E6B',
      mirror: false,
      showspikes: false,
    },
    yaxis2: {
      title: { text: 'Temp / Battery (V)' },
      side: 'right',
      overlaying: 'y',
      rangemode: 'normal',
      automargin: true,
      showgrid: false,
      showline: true,
      linewidth: 2,
      linecolor: '#4A90D9',
      mirror: false,
      showspikes: false,
    },
    shapes: [],
    showlegend: false,
    // 'closest' mode does NOT draw horizontal connector lines
    hovermode: 'closest',
    dragmode: 'zoom',
    margin: { t: 20, r: 70, b: 120, l: 70 },
  };

  plotConfig = PLOTLY_CHART_CONFIG;

  private destroy$ = new Subject<void>();

  constructor(
    private state: SpectralStateService,
    private api: SpectralApiService,
    private cdr: ChangeDetectorRef,
    private el: ElementRef,
    private zone: NgZone
  ) {}

  ngOnInit() {
    this.state.selectedAxis$.pipe(takeUntil(this.destroy$)).subscribe(axis => {
      this.chartTitle = `Vibration Trend (${this.toAxisLabel(axis)})`;
      this.cdr.markForCheck();
    });

    this.state.trendChartPayload$.pipe(takeUntil(this.destroy$)).subscribe(payload => {
      this.buildTraces(payload);
    });
  }

  ngAfterViewInit() {
    // Attach native Plotly hover/unhover events after chart renders
    setTimeout(() => this.attachPlotlyEvents(), 1500);
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
    this.detachPlotlyEvents();
  }

  /**
   * Attach directly to Plotly's native DOM events.
   * This bypasses angular-plotly.js wrapper entirely.
   */
  private attachPlotlyEvents() {
    const root = this.el.nativeElement;
    this.plotElement = root.querySelector('.js-plotly-plot');
    if (!this.plotElement) {
      setTimeout(() => this.attachPlotlyEvents(), 500);
      return;
    }

    // Hover: show custom tooltip
    this.plotElement.on('plotly_hover', (data: any) => {
      this.zone.run(() => this.showTooltip(data));
    });

    // Unhover: hide custom tooltip
    this.plotElement.on('plotly_unhover', () => {
      this.zone.run(() => this.hideTooltip());
    });

    // Sync slider handles when user zooms/pans directly on chart.
    this.plotElement.on('plotly_relayout', (eventData: any) => {
      this.zone.run(() => this.syncSliderToPlotRange(eventData));
    });
  }

  private detachPlotlyEvents() {
    if (this.plotElement) {
      this.plotElement.removeAllListeners('plotly_hover');
      this.plotElement.removeAllListeners('plotly_unhover');
      this.plotElement.removeAllListeners('plotly_relayout');
    }
  }

  private showTooltip(data: any) {
    if (!data?.points?.[0] || !this.lastPayload) {
      this.tooltipVisible = false;
      this.cdr.detectChanges();
      return;
    }

    const hoveredPoint = data.points[0];
    const hoveredTimeMs = new Date(hoveredPoint.x).getTime();

    // Find the closest data point by timestamp
    let closest: TrendDataPoint | null = null;
    let minDiff = Infinity;
    for (const dp of this.lastPayload.dataPoints) {
      const tsMs = dp.timestamp > 10_000_000_000 ? dp.timestamp : dp.timestamp * 1000;
      const diff = Math.abs(tsMs - hoveredTimeMs);
      if (diff < minDiff) {
        minDiff = diff;
        closest = dp;
      }
    }

    if (!closest || minDiff > 3600000) {
      // No point within 1 hour
      this.tooltipVisible = false;
      this.cdr.detectChanges();
      return;
    }

    // Build tooltip rows from ALL metric configs
    this.tooltipRows = [];
    for (const config of this.lastPayload.metricConfigs) {
      const val = this.getMetricValue(closest.values, config.key);
      if (val != null) {
        this.tooltipRows.push({
          label: config.label,
          value: val.toFixed(6),
          color: config.color,
        });
      }
    }

    // Format time
    const ts = closest.timestamp > 10_000_000_000 ? closest.timestamp : closest.timestamp * 1000;
    const d = new Date(ts);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    this.tooltipTime = `${months[d.getMonth()]} ${d.getDate()} ${hh}:${mm}`;

    // Position tooltip near the hovered point
    const wrapperRect = this.chartWrapper.nativeElement.getBoundingClientRect();
    const mouseEvent = data.event;
    if (mouseEvent) {
      let tx = mouseEvent.clientX - wrapperRect.left + 20;
      let ty = mouseEvent.clientY - wrapperRect.top - 20;

      // Keep tooltip inside chart bounds
      if (tx + 240 > wrapperRect.width) {
        tx = mouseEvent.clientX - wrapperRect.left - 250;
      }
      if (ty < 10) {
        ty = 10;
      }

      this.tooltipX = tx;
      this.tooltipY = ty;
    }

    this.tooltipVisible = true;
    this.cdr.detectChanges();
  }

  private hideTooltip() {
    this.tooltipVisible = false;
    this.cdr.detectChanges();
  }

  private getMetricValue(values: Record<string, number | null> | undefined, key: string): number | null {
    if (!values) return null;
    if (values[key] != null) return values[key] as number;
    if (key.startsWith('peakToPeak')) {
      const alias = key.replace('peakToPeak', 'peakPeak');
      return (values[alias] as number | null | undefined) ?? null;
    }
    if (key.startsWith('peakPeak')) {
      const canonical = key.replace('peakPeak', 'peakToPeak');
      return (values[canonical] as number | null | undefined) ?? null;
    }
    return null;
  }

  private buildTraces(payload: TrendChartPayload) {
    this.lastPayload = payload;
    const { dataPoints, metricConfigs, signalType, timeRange, activeRangeMs } = payload;
    const sortedDataPoints = [...dataPoints].sort((a, b) => {
      const aMs = this.toEpochMs(a.timestamp) ?? 0;
      const bMs = this.toEpochMs(b.timestamp) ?? 0;
      return aMs - bMs;
    });

    if (!sortedDataPoints.length || !metricConfigs.length) {
      this.traces = [];
      this.sliderDataPoints = [];
      this.rangeStartIndex = 0;
      this.rangeEndIndex = 0;
      this.maxDataIndex = 0;
      this.layout = { ...this.layout, shapes: this.buildShapes() };
      this.cdr.detectChanges();
      setTimeout(() => {
        this.revision++;
        this.cdr.detectChanges();
      });
      return;
    }

    const requestedRange = activeRangeMs ?? this.computeHomeXRange(sortedDataPoints, timeRange);

    const boundedForSlider = requestedRange
      ? sortedDataPoints.filter(point => {
          const tsMs = this.toEpochMs(point.timestamp);
          return tsMs != null && tsMs >= requestedRange[0] && tsMs <= requestedRange[1];
        })
      : sortedDataPoints;

    this.sliderDataPoints = boundedForSlider.length ? boundedForSlider : sortedDataPoints;
    this.homeXRange = this.getDataPointRange(this.sliderDataPoints) ?? requestedRange;
    this.maxDataIndex = Math.max(0, this.sliderDataPoints.length - 1);
    this.rangeStartIndex = 0;
    this.rangeEndIndex = this.maxDataIndex;
    this.minRangePoints = this.computeMinRangePoints(this.sliderDataPoints);

    const newTraces: any[] = [];

    // Line traces (native tooltip suppressed)
    metricConfigs.forEach(metric => {
      const xData: Date[] = [];
      const yData: (number | null)[] = [];
      sortedDataPoints.forEach(point => {
        const tsMs = point.timestamp > 10_000_000_000 ? point.timestamp : point.timestamp * 1000;
        xData.push(new Date(tsMs));
        yData.push(this.getMetricValue(point.values, metric.key));
      });
      newTraces.push({
        x: xData,
        y: yData,
        name: metric.label,
        type: 'scatter',
        mode: 'lines',
        yaxis: metric.isSecondaryAxis ? 'y2' : 'y',
        line: { color: metric.color, width: 2 },
        connectgaps: true,
        customdata: sortedDataPoints.map(p => ({
          timestamp: p.timestamp,
          hasRawWaveform: p.hasRawWaveform,
        })),
        hoverinfo: 'none',
      });
    });

    // Check if any primary-axis traces exist
    const hasPrimaryAxisTraces = metricConfigs.some(m => !m.isSecondaryAxis);

    // If primary-axis metric is NOT selected, add an invisible dummy trace to force yaxis to render
    if (!hasPrimaryAxisTraces) {
      const lastTsMs = sortedDataPoints.length
        ? (sortedDataPoints[sortedDataPoints.length - 1].timestamp > 10_000_000_000
            ? sortedDataPoints[sortedDataPoints.length - 1].timestamp
            : sortedDataPoints[sortedDataPoints.length - 1].timestamp * 1000)
        : Date.now();
      newTraces.push({
        x: [new Date(lastTsMs)],
        y: [0],
        yaxis: 'y',
        type: 'scatter',
        mode: 'lines',
        line: { width: 0 },
        hoverinfo: 'skip',
        showlegend: false,
        opacity: 0,
      });
    }

    // Waveform-available markers on EACH active parameter
    const waveformPoints = sortedDataPoints.filter(p => p.hasRawWaveform === true);
    if (waveformPoints.length > 0) {
      metricConfigs.forEach(metric => {
        const metricWaveformPoints = waveformPoints.filter(p => this.getMetricValue(p.values, metric.key) != null);
        if (!metricWaveformPoints.length) return;

        newTraces.push({
          x: metricWaveformPoints.map(p => new Date(p.timestamp > 10_000_000_000 ? p.timestamp : p.timestamp * 1000)),
          y: metricWaveformPoints.map(p => this.getMetricValue(p.values, metric.key)),
          type: 'scatter',
          mode: 'markers',
          name: `${metric.label} Waveform`,
          marker: {
            color: metric.color,
            size: 8,
            symbol: 'circle',
            line: { color: '#FFFFFF', width: 1 },
          },
          yaxis: metric.isSecondaryAxis ? 'y2' : 'y',
          customdata: metricWaveformPoints.map(p => ({
            timestamp: p.timestamp,
            hasRawWaveform: true,
          })),
          hoverinfo: 'none',
          showlegend: false,
        });
      });
    }

    const yTitle = signalType === 'acceleration' ? 'Vibration (g)' : 'Vibration (in/s)';

    // Apply yaxis styling based on whether primary-axis traces exist
    const yaxisConfig = hasPrimaryAxisTraces
      ? {
          side: 'left',
          title: { text: yTitle },
          rangemode: 'normal',
          automargin: true,
          gridcolor: '#F0F0F0',
          showline: true,
          linewidth: 2,
          linecolor: '#2c3e50',
          mirror: false,
          showspikes: false,
          showticklabels: true,
          showgrid: true,
          zeroline: false,
          autorange: true,
          fixedrange: false,
        }
      : {
          showline: true,
          linecolor: '#2c3e50',
          linewidth: 2,
          showticklabels: false,
          ticks: '',
          showgrid: false,
          zeroline: false,
          fixedrange: true,
          title: { text: '' },
        };

    this.traces = [...newTraces];

    const nextXAxis: any = {
      ...this.layout.xaxis,
      ticklabeloverflow: 'allow',
      automargin: true,
      autorange: this.homeXRange ? false : true,
      ...(this.homeXRange
        ? { range: [new Date(this.homeXRange[0]), new Date(this.homeXRange[1])] }
        : {}),
    };
    if (!this.homeXRange) {
      delete nextXAxis.range;
    }

    const nextY2Axis: any = {
      ...this.layout.yaxis2,
      rangemode: 'normal',
      automargin: true,
      autorange: true,
      fixedrange: false,
    };
    delete nextY2Axis.range;

    const nextYAxis: any = { ...yaxisConfig };
    if (nextYAxis.autorange) {
      delete nextYAxis.range;
    }

    this.layout = {
      ...this.layout,
      xaxis: nextXAxis,
      yaxis: nextYAxis,
      yaxis2: nextY2Axis,
      shapes: this.buildShapes(),
    };

    this.homeTracesSnapshot = JSON.parse(JSON.stringify(this.traces));
    this.homeLayoutSnapshot = JSON.parse(JSON.stringify(this.layout));

    this.cdr.detectChanges();
    setTimeout(() => {
      this.revision++;
      this.cdr.detectChanges();
      // Re-attach Plotly events after re-render
      this.detachPlotlyEvents();
      setTimeout(() => this.attachPlotlyEvents(), 300);
    });
  }

  onPlotlyClick(event: any) {
    if (!event?.points?.[0]) return;

    const point = event.points[0];
    const customdata = point.customdata;
    if (customdata?.hasRawWaveform) {
      const rawTimestamp = customdata?.timestamp ?? point?.x;
      const selectedMs = this.toEpochMs(rawTimestamp);
      if (selectedMs != null) {
        this.selectedTimestampMs = selectedMs;
        this.updateSelectionLine();
      }

      const timestamp = customdata.timestamp > 10_000_000_000
        ? Math.floor(customdata.timestamp / 1000)
        : customdata.timestamp;
      const sensorId = this.state.selectedSensorId$.getValue();
      if (!sensorId || !timestamp) return;

      this.state.waveformLoading$.next(true);
      this.state.waveformError$.next(null);

      this.api.getWaveformData(sensorId, timestamp).subscribe({
        next: data => {
          this.state.waveformData$.next(data);
          this.state.waveformLoading$.next(false);
        },
        error: () => {
          this.state.waveformError$.next('Failed to load waveform data');
          this.state.waveformLoading$.next(false);
        },
      });
    }
  }

  onResetViewClick() {
    this.resetView();
  }

  resetZoom() {
    this.resetView();
  }

  onRangeStartInput(value: string) {
    const next = Number(value);
    if (!Number.isFinite(next)) return;
    const [start, end] = this.clampRange(next, this.rangeEndIndex);
    this.rangeStartIndex = start;
    this.rangeEndIndex = end;
    this.applySliderWindow();
  }

  onRangeEndInput(value: string) {
    const next = Number(value);
    if (!Number.isFinite(next)) return;
    const [start, end] = this.clampRange(this.rangeStartIndex, next);
    this.rangeStartIndex = start;
    this.rangeEndIndex = end;
    this.applySliderWindow();
  }

  onWindowDragStart(event: MouseEvent) {
    if (!this.rangeTrack?.nativeElement || this.maxDataIndex <= 0) return;
    this.dragState = {
      startX: event.clientX,
      startIndex: this.rangeStartIndex,
      endIndex: this.rangeEndIndex,
    };

    const onMove = (moveEvent: MouseEvent) => {
      if (!this.dragState || !this.rangeTrack?.nativeElement) return;
      const rect = this.rangeTrack.nativeElement.getBoundingClientRect();
      if (rect.width <= 0) return;
      const deltaPx = moveEvent.clientX - this.dragState.startX;
      const deltaPoints = Math.round((deltaPx / rect.width) * this.maxDataIndex);
      const size = this.dragState.endIndex - this.dragState.startIndex;

      let nextStart = this.dragState.startIndex + deltaPoints;
      let nextEnd = this.dragState.endIndex + deltaPoints;
      if (nextStart < 0) {
        nextEnd += -nextStart;
        nextStart = 0;
      }
      if (nextEnd > this.maxDataIndex) {
        const overshoot = nextEnd - this.maxDataIndex;
        nextStart -= overshoot;
        nextEnd = this.maxDataIndex;
      }
      if (nextStart < 0) {
        nextStart = 0;
        nextEnd = Math.min(this.maxDataIndex, size);
      }

      const [start, end] = this.clampRange(nextStart, nextEnd);
      this.rangeStartIndex = start;
      this.rangeEndIndex = end;
      this.applySliderWindow();
    };

    const onUp = () => {
      this.dragState = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  private resetView() {
    if (this.homeLayoutSnapshot && this.homeTracesSnapshot.length) {
      this.selectedTimestampMs = null;
      this.traces = JSON.parse(JSON.stringify(this.homeTracesSnapshot));
      this.layout = JSON.parse(JSON.stringify(this.homeLayoutSnapshot));
      this.revision++;
      this.cdr.detectChanges();
      if (this.maxDataIndex > 0) {
        this.rangeStartIndex = 0;
        this.rangeEndIndex = this.maxDataIndex;
      }
      setTimeout(() => {
        this.detachPlotlyEvents();
        setTimeout(() => this.attachPlotlyEvents(), 200);
      });
      return;
    }

    const updates: Record<string, any> = {};
    if (this.homeXRange) {
      updates['xaxis.autorange'] = false;
      updates['xaxis.range'] = [new Date(this.homeXRange[0]), new Date(this.homeXRange[1])];
    } else {
      updates['xaxis.autorange'] = true;
    }

    this.applyAxisUpdates(updates);

    this.selectedTimestampMs = null;
    this.updateSelectionLine();
  }

  private applyAxisUpdates(updates: Record<string, any>) {
    const nextLayout: any = {
      ...this.layout,
      xaxis: { ...(this.layout?.xaxis || {}) },
      yaxis: { ...(this.layout?.yaxis || {}) },
      yaxis2: { ...(this.layout?.yaxis2 || {}) },
    };

    if (Object.prototype.hasOwnProperty.call(updates, 'xaxis.range')) {
      nextLayout.xaxis.range = updates['xaxis.range'];
    }
    if (Object.prototype.hasOwnProperty.call(updates, 'xaxis.autorange')) {
      nextLayout.xaxis.autorange = updates['xaxis.autorange'];
    }

    if (Object.prototype.hasOwnProperty.call(updates, 'yaxis.range')) {
      nextLayout.yaxis.range = updates['yaxis.range'];
    }
    if (Object.prototype.hasOwnProperty.call(updates, 'yaxis.autorange')) {
      nextLayout.yaxis.autorange = updates['yaxis.autorange'];
    }

    if (Object.prototype.hasOwnProperty.call(updates, 'yaxis2.range')) {
      nextLayout.yaxis2.range = updates['yaxis2.range'];
    }
    if (Object.prototype.hasOwnProperty.call(updates, 'yaxis2.autorange')) {
      nextLayout.yaxis2.autorange = updates['yaxis2.autorange'];
    }

    this.layout = nextLayout;
    this.revision++;
    this.cdr.detectChanges();
  }

  private updateSelectionLine() {
    this.layout = {
      ...this.layout,
      shapes: this.buildShapes(),
    };
    this.revision++;
    this.cdr.detectChanges();
  }

  private buildShapes() {
    const shapes: any[] = [
      {
        type: 'rect',
        xref: 'paper',
        yref: 'paper',
        x0: 0,
        y0: 0,
        x1: 1,
        y1: 1,
        line: { color: '#D7DFEA', width: 1 },
        fillcolor: 'rgba(0,0,0,0)',
        layer: 'above',
      },
    ];

    if (this.selectedTimestampMs != null) {
      shapes.push({
        type: 'line',
        xref: 'x',
        yref: 'paper',
        x0: new Date(this.selectedTimestampMs),
        x1: new Date(this.selectedTimestampMs),
        y0: 0,
        y1: 1,
        line: { color: '#EF4444', width: 2 },
        layer: 'above',
      });
    }

    return shapes;
  }

  private parseRange(range: any, isDate: boolean): [number, number] | null {
    if (!Array.isArray(range) || range.length !== 2) return null;
    const min = isDate ? this.toEpochMs(range[0]) : Number(range[0]);
    const max = isDate ? this.toEpochMs(range[1]) : Number(range[1]);
    if (min == null || max == null || Number.isNaN(min) || Number.isNaN(max)) return null;
    return [min, max];
  }

  private computeHomeXRange(
    dataPoints: TrendDataPoint[],
    timeRange: TimeRange
  ): [number, number] | null {
    if (!dataPoints.length) return null;
    if (timeRange === 'custom') return null;
    const durationMsByRange = {
      '7d': 7 * 24 * 60 * 60 * 1000,
      '30d': 30 * 24 * 60 * 60 * 1000,
      '60d': 60 * 24 * 60 * 60 * 1000,
      '90d': 90 * 24 * 60 * 60 * 1000,
    } as const;
    const nowMs = Date.now();
    const minMs = nowMs - durationMsByRange[timeRange];
    return [minMs, nowMs];
  }

  private computeMinRangePoints(dataPoints: TrendDataPoint[]): number {
    if (dataPoints.length < 2) return 1;
    const diffs: number[] = [];
    for (let i = 1; i < dataPoints.length; i++) {
      const prev = this.toEpochMs(dataPoints[i - 1].timestamp);
      const next = this.toEpochMs(dataPoints[i].timestamp);
      if (prev != null && next != null && next > prev) diffs.push(next - prev);
    }
    if (!diffs.length) return 1;
    diffs.sort((a, b) => a - b);
    const median = diffs[Math.floor(diffs.length / 2)] || 1;
    const minWindowMs = 60 * 60 * 1000; // 1 hour minimum
    return Math.max(1, Math.ceil(minWindowMs / median));
  }

  private getDataPointRange(dataPoints: TrendDataPoint[]): [number, number] | null {
    if (!dataPoints.length) return null;
    const timestamps = dataPoints
      .map(point => this.toEpochMs(point.timestamp))
      .filter((value: number | null): value is number => value != null && Number.isFinite(value));
    if (!timestamps.length) return null;
    const min = Math.min(...timestamps);
    const max = Math.max(...timestamps);
    if (max <= min) return null;
    return [min, max];
  }

  private clampRange(start: number, end: number): [number, number] {
    const max = this.maxDataIndex;
    const minWindow = Math.min(this.minRangePoints, max);
    let s = Math.max(0, Math.min(start, max));
    let e = Math.max(0, Math.min(end, max));
    if (e - s < minWindow) {
      e = Math.min(max, s + minWindow);
      if (e - s < minWindow) s = Math.max(0, e - minWindow);
    }
    return [s, e];
  }

  private applySliderWindow() {
    if (!this.sliderDataPoints.length) return;
    const start = this.sliderDataPoints[this.rangeStartIndex];
    const end = this.sliderDataPoints[this.rangeEndIndex];
    const startMs = this.toEpochMs(start?.timestamp);
    const endMs = this.toEpochMs(end?.timestamp);
    if (startMs == null || endMs == null || endMs <= startMs) return;
    this.applyAxisUpdates({
      'xaxis.autorange': false,
      'xaxis.range': [new Date(startMs), new Date(endMs)],
    });
  }

  private syncSliderToPlotRange(eventData: any) {
    if (!this.sliderDataPoints.length) return;

    const xRange = this.extractRelayoutXRange(eventData);
    if (!xRange) {
      // Autorange/home reset should map slider to full window.
      if (eventData?.['xaxis.autorange'] === true && this.maxDataIndex > 0) {
        if (this.rangeStartIndex !== 0 || this.rangeEndIndex !== this.maxDataIndex) {
          this.rangeStartIndex = 0;
          this.rangeEndIndex = this.maxDataIndex;
          this.cdr.detectChanges();
        }
      }
      return;
    }

    const [rangeStartMs, rangeEndMs] = xRange;
    if (rangeEndMs <= rangeStartMs) return;

    const startIdx = this.findClosestIndex(rangeStartMs, 'start');
    const endIdx = this.findClosestIndex(rangeEndMs, 'end');
    const [clampedStart, clampedEnd] = this.clampRange(startIdx, endIdx);

    if (clampedStart === this.rangeStartIndex && clampedEnd === this.rangeEndIndex) return;

    this.rangeStartIndex = clampedStart;
    this.rangeEndIndex = clampedEnd;
    this.cdr.detectChanges();
  }

  private extractRelayoutXRange(eventData: any): [number, number] | null {
    const startValue = eventData?.['xaxis.range[0]'] ?? eventData?.xaxis?.range?.[0];
    const endValue = eventData?.['xaxis.range[1]'] ?? eventData?.xaxis?.range?.[1];
    const startMs = this.toEpochMs(startValue);
    const endMs = this.toEpochMs(endValue);
    if (startMs != null && endMs != null && endMs > startMs) {
      return [startMs, endMs];
    }

    const liveStart = this.toEpochMs(this.plotElement?.layout?.xaxis?.range?.[0]);
    const liveEnd = this.toEpochMs(this.plotElement?.layout?.xaxis?.range?.[1]);
    if (liveStart != null && liveEnd != null && liveEnd > liveStart) {
      return [liveStart, liveEnd];
    }
    return null;
  }

  private findClosestIndex(targetMs: number, side: 'start' | 'end'): number {
    if (!this.sliderDataPoints.length) return 0;
    const timestamps = this.sliderDataPoints.map(point => this.toEpochMs(point.timestamp));
    if (side === 'start') {
      for (let i = 0; i < timestamps.length; i++) {
        const tsMs = timestamps[i];
        if (tsMs != null && tsMs >= targetMs) return i;
      }
      return this.maxDataIndex;
    }

    for (let i = timestamps.length - 1; i >= 0; i--) {
      const tsMs = timestamps[i];
      if (tsMs != null && tsMs <= targetMs) return i;
    }
    return 0;
  }

  private getTraceDateRange(): [number, number] | null {
    const times = (this.traces || [])
      .flatMap((trace: any) => Array.isArray(trace?.x) ? trace.x : [])
      .map((value: unknown) => this.toEpochMs(value))
      .filter((value: number | null): value is number => value != null && Number.isFinite(value));

    if (!times.length) return null;
    return [Math.min(...times), Math.max(...times)];
  }

  private getTraceValueRange(axis: 'y' | 'y2'): [number, number] | null {
    const values = (this.traces || [])
      .filter((trace: any) => {
        const traceAxis = trace?.yaxis || 'y';
        return axis === 'y' ? traceAxis === 'y' : traceAxis === 'y2';
      })
      .flatMap((trace: any) => Array.isArray(trace?.y) ? trace.y : [])
      .map((value: unknown) => Number(value))
      .filter((value: number) => Number.isFinite(value));

    if (!values.length) return null;
    return [Math.min(...values), Math.max(...values)];
  }

  private toEpochMs(value: unknown): number | null {
    if (value == null) return null;
    if (typeof value === 'number') return value > 10_000_000_000 ? value : value * 1000;
    const date = new Date(value as string);
    const ms = date.getTime();
    return Number.isNaN(ms) ? null : ms;
  }

  private toAxisLabel(axis: string | null | undefined): string {
    if (axis === 'horiz') return 'Horizontal';
    if (axis === 'axial') return 'Axial';
    return 'Vertical';
  }
}

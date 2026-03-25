import { Component, OnInit, OnDestroy, ChangeDetectorRef, ElementRef, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PlotlyComponent } from 'angular-plotly.js';
import { SpectralStateService } from '../../services/spectral-state.service';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { WaveformResponse } from '../../models/spectral.models';
import { AXIS_LINE_STYLE, PLOTLY_CHART_CONFIG } from '../../utils/plotly-config';

interface PlotlyTrace {
  x: number[];
  y: number[];
  name: string;
  type: string;
  mode: string;
  line?: { color: string; width: number };
  hovertemplate?: string;
}

interface PlotlyLayout {
  xaxis: {
    title: { text: string; standoff?: number; font?: { size: number } };
    gridcolor: string;
    showspikes?: boolean;
    spikeformat?: string;
    showline?: boolean;
    linewidth?: number;
    linecolor?: string;
    mirror?: boolean;
  };
  yaxis: {
    title: { text: string; standoff?: number; font?: { size: number } };
    gridcolor: string;
    showspikes?: boolean;
    spikeformat?: string;
    showline?: boolean;
    linewidth?: number;
    linecolor?: string;
    mirror?: boolean;
  };
  showlegend: boolean;
  hovermode: string;
  margin: { t: number; r: number; b: number; l: number };
}

@Component({
  selector: 'app-time-waveform-chart',
  standalone: true,
  imports: [CommonModule, PlotlyComponent],
  templateUrl: './time-waveform-chart.component.html',
  styleUrls: ['./time-waveform-chart.component.scss']
})
export class TimeWaveformChartComponent implements OnInit, OnDestroy {
  @ViewChild('rangeTrack') rangeTrack!: ElementRef<HTMLDivElement>;

  traces: PlotlyTrace[] = [];
  revision = 0;
  rangeStartIndex = 0;
  rangeEndIndex = 0;
  maxDataIndex = 0;
  minRangePoints = 16;
  layout: PlotlyLayout = {
    xaxis: {
      title: { text: 'Time (s)', standoff: 6, font: { size: 12 } },
      gridcolor: '#F0F0F0',
      showspikes: true,
      spikeformat: '.3f',
      ...AXIS_LINE_STYLE
    },
    yaxis: {
      title: { text: 'Acceleration (g)', standoff: 8, font: { size: 12 } },
      gridcolor: '#F0F0F0',
      showspikes: true,
      spikeformat: '.4f',
      ...AXIS_LINE_STYLE
    },
    showlegend: false,
    hovermode: 'closest',
    margin: { t: 20, r: 20, b: 70, l: 70 }
  };
  plotConfig = PLOTLY_CHART_CONFIG;

  private destroy$ = new Subject<void>();
  private dragState: { startX: number; startIndex: number; endIndex: number } | null = null;

  constructor(
    private state: SpectralStateService,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit() {
    this.state.waveformData$.pipe(takeUntil(this.destroy$)).subscribe(waveformData => {
      if (waveformData) {
        this.updateTraces(waveformData);
      }
    });

    this.state.selectedAxis$.pipe(takeUntil(this.destroy$)).subscribe(() => {
      const waveformData = this.state.waveformData$.getValue();
      if (waveformData) {
        this.updateTraces(waveformData);
      }
    });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private updateTraces(waveformData: WaveformResponse) {
    // Guard against missing waveform data
    if (!waveformData || !waveformData.data) {
      this.traces = [];
      this.cdr.detectChanges();
      return;
    }

    const selectedAxis = (this.state.selectedAxis$.getValue() || 'axial') as 'horiz' | 'vert' | 'axial';
    const sampleRate = waveformData.config?.sampleRate_Hz || 10240;

    let waveformArray: number[] = [];
    let axisLabel = '';

    switch (selectedAxis) {
      case 'horiz':
        waveformArray = waveformData.data.horiz || [];
        axisLabel = 'Horizontal';
        break;
      case 'vert':
        waveformArray = waveformData.data.vert || [];
        axisLabel = 'Vertical';
        break;
      case 'axial':
        waveformArray = waveformData.data.axial || [];
        axisLabel = 'Axial';
        break;
    }

    // Guard against empty waveform data
    if (!waveformArray || waveformArray.length === 0) {
      this.traces = [];
      this.cdr.detectChanges();
      return;
    }

    const timeArray = waveformArray.map((_, i) => i / sampleRate);

    const trace: PlotlyTrace = {
      x: timeArray,
      y: waveformArray,
      name: `${axisLabel} Waveform`,
      type: 'scattergl',
      mode: 'lines',
      line: { color: '#4A90D9', width: 1 },
      hovertemplate: 'Time: %{x:.3f} s<br>Amplitude: %{y:.4~g} g<extra></extra>'
    };

    this.traces = [trace];
    this.maxDataIndex = Math.max(0, trace.x.length - 1);
    this.rangeStartIndex = 0;
    this.rangeEndIndex = this.maxDataIndex;
    this.minRangePoints = Math.max(16, Math.ceil((this.maxDataIndex + 1) * 0.01));

    const fullStart = trace.x[0] ?? 0;
    const fullEnd = trace.x[this.maxDataIndex] ?? fullStart;
    this.layout = {
      ...this.layout,
      xaxis: {
        ...this.layout.xaxis,
        autorange: false,
        range: [fullStart, fullEnd],
      } as any,
    };
    this.cdr.detectChanges();
    setTimeout(() => {
      this.revision++;
      this.cdr.detectChanges();
    });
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

  resetSliderRange() {
    if (!this.traces.length || !this.traces[0].x.length) return;
    this.rangeStartIndex = 0;
    this.rangeEndIndex = this.maxDataIndex;
    this.applySliderWindow();
  }

  resetZoom() {
    if (!this.traces.length) return;
    this.rangeStartIndex = 0;
    this.rangeEndIndex = this.maxDataIndex;
    const nextLayout: any = {
      ...this.layout,
      xaxis: { ...this.layout.xaxis, autorange: true },
      yaxis: { ...this.layout.yaxis, autorange: true },
    };
    delete nextLayout.xaxis?.range;
    delete nextLayout.yaxis?.range;
    this.layout = nextLayout;
    this.cdr.detectChanges();
    setTimeout(() => {
      this.revision++;
      this.cdr.detectChanges();
    });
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
    const xValues = this.traces[0]?.x;
    if (!xValues?.length) return;
    const startX = xValues[this.rangeStartIndex];
    const endX = xValues[this.rangeEndIndex];
    if (!Number.isFinite(startX) || !Number.isFinite(endX) || endX <= startX) return;

    this.layout = {
      ...this.layout,
      xaxis: {
        ...this.layout.xaxis,
        autorange: false,
        range: [startX, endX],
      } as any,
    };
    this.revision++;
    this.cdr.detectChanges();
  }
}

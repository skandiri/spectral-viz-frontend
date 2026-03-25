import { Component, OnInit, OnDestroy, ChangeDetectorRef, ElementRef, ViewChild, AfterViewInit, NgZone } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PlotlyComponent } from 'angular-plotly.js';
import Plotly from 'plotly.js-dist-min';
import { SpectralStateService } from '../../services/spectral-state.service';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { WaveformResponse } from '../../models/spectral.models';
import { computeFFT } from '../../utils/fft-utils';
import { AXIS_LINE_STYLE, PLOTLY_CHART_CONFIG } from '../../utils/plotly-config';

interface PlotlyTrace {
  x: number[];
  y: number[];
  customdata?: number[];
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
  selector: 'app-fft-chart',
  standalone: true,
  imports: [CommonModule, PlotlyComponent],
  templateUrl: './fft-chart.component.html',
  styleUrls: ['./fft-chart.component.scss']
})
export class FFTChartComponent implements OnInit, OnDestroy, AfterViewInit {
  @ViewChild('chartRoot') chartRoot!: ElementRef<HTMLDivElement>;
  @ViewChild('rangeTrack') rangeTrack!: ElementRef<HTMLDivElement>;

  traces: PlotlyTrace[] = [];
  revision = 0;
  rangeStartIndex = 0;
  rangeEndIndex = 0;
  maxDataIndex = 0;
  minRangePoints = 16;
  layout: PlotlyLayout = {
    xaxis: {
      title: { text: 'Frequency (Hz)', standoff: 6, font: { size: 12 } },
      gridcolor: '#F0F0F0',
      showspikes: true,
      spikeformat: '.2f',
      ...AXIS_LINE_STYLE
    },
    yaxis: {
      title: { text: 'Amplitude (g rms)', standoff: 8, font: { size: 12 } },
      gridcolor: '#F0F0F0',
      showspikes: true,
      spikeformat: '.5f',
      ...AXIS_LINE_STYLE
    },
    showlegend: false,
    hovermode: 'closest',
    margin: { t: 20, r: 20, b: 70, l: 70 }
  };
  plotConfig = PLOTLY_CHART_CONFIG;

  private destroy$ = new Subject<void>();
  private dragState: { startX: number; startIndex: number; endIndex: number } | null = null;
  private plotElement: any = null;
  private pendingRange: [number, number] | null = null;
  private rafId: number | null = null;

  constructor(
    private state: SpectralStateService,
    private cdr: ChangeDetectorRef,
    private zone: NgZone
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
    if (this.rafId != null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.destroy$.next();
    this.destroy$.complete();
  }

  ngAfterViewInit() {
    setTimeout(() => this.attachPlotElement(), 300);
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

    const fftResult = computeFFT(waveformArray, sampleRate);
    const cpmData = fftResult.frequencies.map(f => f * 60);

    const trace: PlotlyTrace = {
      x: fftResult.frequencies,
      y: fftResult.magnitudes,
      customdata: cpmData,
      name: `${axisLabel} FFT`,
      type: 'scattergl',
      mode: 'lines',
      line: { color: '#2196F3', width: 1 },
      hovertemplate: 'Frequency: %{x:.2f} Hz<br>Amplitude: %{y:.5f} g rms<br>CPM: %{customdata:.1f}<extra></extra>'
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
      setTimeout(() => this.attachPlotElement(), 50);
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
      this.applySliderWindow(false);
      this.cdr.detectChanges();
    };

    const onUp = () => {
      this.dragState = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      this.commitCurrentRangeToLayout();
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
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

    if (this.plotElement) {
      try {
        Plotly.relayout(this.plotElement, {
          'xaxis.autorange': true,
          'yaxis.autorange': true,
        });
      } catch {
        // fall back to revision-based update below
      }
    }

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

  private applySliderWindow(commitLayout: boolean = true) {
    const xValues = this.traces[0]?.x;
    if (!xValues?.length) return;
    const startX = xValues[this.rangeStartIndex];
    const endX = xValues[this.rangeEndIndex];
    if (!Number.isFinite(startX) || !Number.isFinite(endX) || endX <= startX) return;

    if (commitLayout) {
      this.layout = {
        ...this.layout,
        xaxis: {
          ...this.layout.xaxis,
          autorange: false,
          range: [startX, endX],
        } as any,
      };
    }

    this.pendingRange = [startX, endX];
    if (this.rafId != null) return;

    this.zone.runOutsideAngular(() => {
      this.rafId = requestAnimationFrame(() => {
        this.rafId = null;
        if (!this.pendingRange) return;
        const [nextStart, nextEnd] = this.pendingRange;
        this.pendingRange = null;

        if (this.plotElement) {
          try {
            Plotly.relayout(this.plotElement, {
              'xaxis.autorange': false,
              'xaxis.range': [nextStart, nextEnd],
            });
            return;
          } catch {
            // fall back to revision-based update below
          }
        }

        this.zone.run(() => {
          this.revision++;
          this.cdr.detectChanges();
        });
      });
    });
  }

  private commitCurrentRangeToLayout() {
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
    this.cdr.detectChanges();
  }

  private attachPlotElement() {
    const root = this.chartRoot?.nativeElement;
    if (!root) return;
    this.plotElement = root.querySelector('.js-plotly-plot');
  }
}

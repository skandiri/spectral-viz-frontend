export type TimeRange = '7d' | '30d' | '60d' | '90d' | 'custom';

export interface CustomDateRange {
  startMs: number;
  endMs: number;
}

export interface Sensor {
  sensorId: string;
  displayName: string;
  sensorName?: string;
  sensorType: string;
  location: string;
  statusColor?: string;
  config: { sampleRate_Hz: number; accelRange_g: number };
}

export interface TrendDataPoint {
  timestamp: number;
  hasRawWaveform: boolean;
  values: Record<string, number | null>;
}

export interface TrendMetricConfig {
  key: string;
  color: string;
  label: string;
  isSecondaryAxis: boolean;
}

export interface TrendChartPayload {
  dataPoints: TrendDataPoint[];
  metricConfigs: TrendMetricConfig[];
  signalType: 'velocity' | 'acceleration';
  timeRange: TimeRange;
  activeRangeMs?: [number, number];
}

export interface TrendResponse {
  sensorId: string;
  metrics: string[];
  range: string;
  dataPoints: TrendDataPoint[];
}

export interface WaveformResponse {
  sensorId: string;
  timestamp: number;
  sensorType: string;
  config: { sampleRate_Hz: number; accelRange_g: number };
  data: { horiz: number[]; vert: number[]; axial: number[] };
  metadata: {
    sampleCount: number;
    duration_s: number;
    nyquist_Hz: number;
    frequencyResolution_Hz: number;
  };
}

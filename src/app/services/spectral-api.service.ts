import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { Sensor, TrendResponse, WaveformResponse } from '../models/spectral.models';

@Injectable({ providedIn: 'root' })
export class SpectralApiService {
  private baseUrl = 'http://localhost:5002/api/spectral';

  constructor(private http: HttpClient) {}

  getSensors(): Observable<{ sensors: Sensor[] }> {
    return this.http.get<{ sensors: Sensor[] }>(`${this.baseUrl}/sensors`);
  }

  getTrendData(sensorId: string, metrics: string[], range: string, endTime?: number): Observable<TrendResponse> {
    const metricsQuery = metrics.join(',');
    const endTimeQuery = typeof endTime === 'number' && Number.isFinite(endTime)
      ? `&endTime=${Math.floor(endTime)}`
      : '';
    const url = `${this.baseUrl}/trend/${sensorId}?metrics=${metricsQuery}&range=${range}${endTimeQuery}`;
    return this.http.get<TrendResponse>(url);
  }

  getWaveformData(sensorId: string, timestamp: number): Observable<WaveformResponse> {
    const url = `${this.baseUrl}/waveform/${sensorId}/${timestamp}`;
    return this.http.get<WaveformResponse>(url);
  }
}

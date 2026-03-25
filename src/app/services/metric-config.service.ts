import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class MetricConfigService {

  private accelerationParams = [
    { id: 'temperature', label: 'Temperature', color: '#4A90D9' },
    { id: 'battery', label: 'Battery Voltage', color: '#2DD4BF' },
    { id: 'rms', label: 'RMS', color: '#22C55E' },
    { id: 'peakpeak', label: 'Peak-Peak', color: '#F59E0B' },
    { id: 'peak', label: 'Peak', color: '#8B5CF6' },
    { id: 'crestfactor', label: 'Crest Factor', color: '#EF4444' },
  ];

  private velocityParams = [
    { id: 'temperature', label: 'Temperature', color: '#4A90D9' },
    { id: 'battery', label: 'Battery Voltage', color: '#2DD4BF' },
    { id: 'rms', label: 'RMS', color: '#22C55E' },
    { id: 'peakpeak', label: 'Peak-Peak', color: '#F59E0B' },
  ];

  getAvailableParams(signalType: 'velocity' | 'acceleration') {
    return signalType === 'acceleration' ? this.accelerationParams : this.velocityParams;
  }

  getMetricKeys(
    signalType: 'velocity' | 'acceleration',
    selectedAxis: 'horiz' | 'vert' | 'axial',
    selectedParameters: string[]
  ): { key: string; color: string; label: string; isSecondaryAxis: boolean }[] {
    const axisMap: Record<string, string> = { horiz: 'Horiz', vert: 'Vert', axial: 'Axial' };
    const axisKey = axisMap[selectedAxis];
    const unitSuffix = signalType === 'acceleration' ? '_g' : '_inps';

    return selectedParameters.map(param => {
      switch (param) {
        case 'temperature':
          return { key: 'temperature_C', color: '#4A90D9', label: 'Temperature (°C)', isSecondaryAxis: true };
        case 'battery':
          return { key: 'batteryVoltage_V', color: '#2DD4BF', label: 'Battery Voltage (V)', isSecondaryAxis: true };
        case 'rms':
          return { key: `rms${axisKey}${unitSuffix}`, color: '#22C55E', label: `RMS (${signalType === 'acceleration' ? 'g' : 'in/s'})`, isSecondaryAxis: false };
        case 'peakpeak':
          return { key: `peakToPeak${axisKey}${unitSuffix}`, color: '#F59E0B', label: `Peak-Peak (${signalType === 'acceleration' ? 'g' : 'in/s'})`, isSecondaryAxis: false };
        case 'peak':
          return { key: `peak${axisKey}_g`, color: '#8B5CF6', label: 'Peak (g)', isSecondaryAxis: false };
        case 'crestfactor':
          return { key: `crestFactor${axisKey}_g`, color: '#EF4444', label: 'Crest Factor', isSecondaryAxis: false };
        default:
          return { key: param, color: '#999', label: param, isSecondaryAxis: false };
      }
    });
  }

  cleanupParamsOnSignalChange(
    newSignalType: 'velocity' | 'acceleration',
    currentParams: string[]
  ): string[] {
    if (newSignalType === 'velocity') {
      const filtered = currentParams.filter(p => !['peak', 'crestfactor'].includes(p));
      return filtered.length > 0 ? filtered : ['rms'];
    }
    return currentParams;
  }

  getParameterColor(paramId: string): string {
    const allParams = [...this.accelerationParams, ...this.velocityParams];
    const param = allParams.find(p => p.id === paramId);
    return param ? param.color : '#999';
  }

  getParameterLabel(paramId: string): string {
    const allParams = [...this.accelerationParams, ...this.velocityParams];
    const param = allParams.find(p => p.id === paramId);
    return param ? param.label : paramId;
  }
}

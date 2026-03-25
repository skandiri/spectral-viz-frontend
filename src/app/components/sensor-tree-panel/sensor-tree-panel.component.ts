import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Sensor } from '../../models/spectral.models';
import { SpectralStateService } from '../../services/spectral-state.service';
import { SpectralApiService } from '../../services/spectral-api.service';

@Component({
  selector: 'app-sensor-tree-panel',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './sensor-tree-panel.component.html',
  styleUrls: ['./sensor-tree-panel.component.scss']
})
export class SensorTreePanelComponent implements OnInit {
  sensors: Sensor[] = [];
  selectedSensorId: string | null = null;
  treeExpanded = true;

  constructor(private state: SpectralStateService, private api: SpectralApiService) {}

  ngOnInit() {
    this.api.getSensors().subscribe(response => {
      this.sensors = response.sensors;
      this.state.sensors$.next(response.sensors);
      if (response.sensors.length > 0 && !this.selectedSensorId) {
        this.selectSensor(response.sensors[0].sensorId);
      }
    });

    this.state.selectedSensorId$.subscribe(id => this.selectedSensorId = id);
  }

  selectSensor(sensorId: string) {
    this.state.selectSensor(sensorId);
  }

  toggleTree() {
    this.treeExpanded = !this.treeExpanded;
  }
}
